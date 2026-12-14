import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  garantirPersistenciaAuth,
  googleProvider,
  type PerfilUsuarioFirestore,
  sincronizarPerfilUsuario,
} from '@/src/firebase';
import {
  desconectarSincronizacaoConta,
  inicializarSincronizacaoConta,
} from '@/src/services/cloudSync';
import {
  aplicarTamanhoFonteNoDocumento,
  useLeiSecaStore,
} from '@/src/store/useLeiSecaStore';

interface AuthContextValue {
  user: User | null;
  perfil: PerfilUsuarioFirestore | null;
  authReady: boolean;
  emailVerificado: boolean;
  sincronizandoConta: boolean;
  entrarComGoogle: () => Promise<void>;
  entrarComEmail: (email: string, senha: string) => Promise<User>;
  criarContaComEmail: (nome: string, email: string, senha: string) => Promise<User>;
  reenviarEmailVerificacao: () => Promise<void>;
  verificarStatusEmail: () => Promise<boolean>;
  enviarRecuperacaoSenha: (email: string) => Promise<void>;
  sair: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [emailVerificado, setEmailVerificado] = useState(false);
  const [perfil, setPerfil] = useState<PerfilUsuarioFirestore | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [sincronizandoConta, setSincronizandoConta] = useState(false);

  const authSeqRef = useRef(0);
  const saindoRef = useRef(false);
  const ultimoUidSincronizadoRef = useRef<string | null>(null);
  const ultimoUidUiLiberadoRef = useRef<string | null>(null);
  const syncEmAndamentoRef = useRef<{ uid: string; promise: Promise<void> } | null>(null);

  const sincronizarSeVerificado = useCallback(
    async (u: User | null, opcoes?: { silencioso?: boolean }) => {
      if (!u || !u.emailVerified || saindoRef.current) {
        if (!saindoRef.current) {
          ultimoUidSincronizadoRef.current = null;
          ultimoUidUiLiberadoRef.current = null;
          setPerfil(null);
          setSincronizandoConta(false);
          await desconectarSincronizacaoConta({ limparDadosLocais: false });
        }
        return;
      }

      if (ultimoUidSincronizadoRef.current === u.uid) {
        ultimoUidUiLiberadoRef.current = u.uid;
        setSincronizandoConta(false);
        return;
      }

      if (syncEmAndamentoRef.current?.uid === u.uid) {
        return syncEmAndamentoRef.current.promise;
      }

      const silencioso =
        Boolean(opcoes?.silencioso) || ultimoUidUiLiberadoRef.current === u.uid;

      if (!silencioso) {
        setSincronizandoConta(true);
      }

      const promessa = (async () => {
        try {
          const p = await sincronizarPerfilUsuario(u);
          if (saindoRef.current || auth.currentUser?.uid !== u.uid) return;
          setPerfil(p);
          await inicializarSincronizacaoConta(u, {
            remoteRevs: {
              studyRev: p?.syncStudyRev ?? 0,
              contentRev: p?.syncContentRev ?? 0,
            },
            onHydrated: () => useLeiSecaStore.getState().recarregarDoBanco(),
          });
          if (saindoRef.current || auth.currentUser?.uid !== u.uid) return;
          await useLeiSecaStore.getState().sincronizarPreferenciasUsuario(
            p
              ? {
                  escalaFonteInterface: p.escalaFonteInterface,
                  tamanhoFonteLeitor: p.tamanhoFonteLeitor,
                }
              : undefined
          );
          if (!saindoRef.current && auth.currentUser?.uid === u.uid) {
            ultimoUidSincronizadoRef.current = u.uid;
          }
        } catch (err) {
          console.warn('Falha ao sincronizar conta no Firestore:', err);
        } finally {
          if (!saindoRef.current && auth.currentUser?.uid === u.uid) {
            ultimoUidUiLiberadoRef.current = u.uid;
          }
          if (syncEmAndamentoRef.current?.uid === u.uid) {
            syncEmAndamentoRef.current = null;
            if (auth.currentUser?.uid === u.uid || !auth.currentUser) {
              setSincronizandoConta(false);
            }
          }
        }
      })();

      syncEmAndamentoRef.current = { uid: u.uid, promise: promessa };
      return promessa;
    },
    []
  );

  useEffect(() => {
    let ativo = true;
    const unsub = onAuthStateChanged(auth, async (usuario) => {
      const seq = ++authSeqRef.current;
      await garantirPersistenciaAuth();
      if (!ativo || seq !== authSeqRef.current) return;

      if (saindoRef.current && usuario) {
        return;
      }

      const verificado = Boolean(usuario?.emailVerified);
      const jaSincronizado =
        Boolean(usuario) &&
        verificado &&
        ultimoUidSincronizadoRef.current === usuario?.uid;
      const jaLiberouUi =
        Boolean(usuario) &&
        verificado &&
        ultimoUidUiLiberadoRef.current === usuario?.uid;

      if (usuario && verificado && !jaSincronizado && !jaLiberouUi) {
        setSincronizandoConta(true);
      }
      setUser(usuario);
      setEmailVerificado(verificado);

      if (usuario && verificado) {
        if (!jaSincronizado) {
          await sincronizarSeVerificado(usuario, { silencioso: jaLiberouUi });
        }
      } else {
        if (seq !== authSeqRef.current) return;
        ultimoUidSincronizadoRef.current = null;
        ultimoUidUiLiberadoRef.current = null;
        setPerfil(null);
        setSincronizandoConta(false);
        await desconectarSincronizacaoConta({ limparDadosLocais: false });
      }

      if (ativo && seq === authSeqRef.current) {
        setAuthReady(true);
      }
    });

    const aoVoltarOnline = () => {
      const atual = auth.currentUser;
      if (
        atual &&
        atual.emailVerified &&
        !saindoRef.current &&
        ultimoUidSincronizadoRef.current !== atual.uid
      ) {
        void sincronizarSeVerificado(atual, { silencioso: true });
      }
    };
    window.addEventListener('online', aoVoltarOnline);

    return () => {
      ativo = false;
      unsub();
      window.removeEventListener('online', aoVoltarOnline);
    };
  }, [sincronizarSeVerificado]);

  const entrarComGoogle = useCallback(async () => {
    await garantirPersistenciaAuth();
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user.emailVerified) {
      setSincronizandoConta(true);
    }
    setUser(cred.user);
    setEmailVerificado(Boolean(cred.user.emailVerified));
    await sincronizarSeVerificado(cred.user);
  }, [sincronizarSeVerificado]);

  const entrarComEmail = useCallback(
    async (email: string, senha: string) => {
      await garantirPersistenciaAuth();
      const cred = await signInWithEmailAndPassword(auth, email.trim(), senha);
      if (!cred.user.emailVerified) {
        await cred.user.reload();
      }
      const atualizado = auth.currentUser ?? cred.user;
      if (atualizado.emailVerified) {
        setSincronizandoConta(true);
      }
      setUser(atualizado);
      setEmailVerificado(Boolean(atualizado.emailVerified));
      if (atualizado.emailVerified) {
        await atualizado.getIdToken(true);
        await sincronizarSeVerificado(atualizado);
      }
      return atualizado;
    },
    [sincronizarSeVerificado]
  );

  const criarContaComEmail = useCallback(
    async (nome: string, email: string, senha: string) => {
      await garantirPersistenciaAuth();
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), senha);
      const nomeLimpo = nome.trim();
      if (nomeLimpo) {
        await updateProfile(cred.user, { displayName: nomeLimpo });
      }
      await sendEmailVerification(cred.user, {
        url: window.location.origin,
      });
      const atualizado = auth.currentUser ?? cred.user;
      setUser(atualizado);
      setEmailVerificado(Boolean(atualizado.emailVerified));
      return atualizado;
    },
    []
  );

  const reenviarEmailVerificacao = useCallback(async () => {
    const atual = auth.currentUser;
    if (!atual) {
      throw new Error('Nenhuma sessão ativa encontrada.');
    }
    await sendEmailVerification(atual, {
      url: window.location.origin,
    });
  }, []);

  const verificarStatusEmail = useCallback(async (): Promise<boolean> => {
    const atual = auth.currentUser;
    if (!atual) return false;
    await atual.reload();
    const recarregado = auth.currentUser;
    if (recarregado?.emailVerified) {
      await recarregado.getIdToken(true);
      setSincronizandoConta(true);
      setUser(recarregado);
      setEmailVerificado(true);
      await sincronizarSeVerificado(recarregado);
      return true;
    }
    setEmailVerificado(false);
    return false;
  }, [sincronizarSeVerificado]);

  const enviarRecuperacaoSenha = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim(), {
      url: window.location.origin,
    });
  }, []);

  const sair = useCallback(async () => {
    if (saindoRef.current) return;
    saindoRef.current = true;
    ultimoUidSincronizadoRef.current = null;
    ultimoUidUiLiberadoRef.current = null;
    try {
      await desconectarSincronizacaoConta({ limparDadosLocais: true });
      await signOut(auth);
      setSincronizandoConta(false);
      setUser(null);
      setEmailVerificado(false);
      setPerfil(null);
      useLeiSecaStore.getState().resetarEstadoSessao();
      aplicarTamanhoFonteNoDocumento();
    } finally {
      saindoRef.current = false;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        perfil,
        authReady,
        emailVerificado,
        sincronizandoConta,
        entrarComGoogle,
        entrarComEmail,
        criarContaComEmail,
        reenviarEmailVerificacao,
        verificarStatusEmail,
        enviarRecuperacaoSenha,
        sair,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider.');
  }
  return ctx;
}
