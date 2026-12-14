import React, { createContext, useContext, useEffect } from 'react';

interface InitialLoadContextValue {
  splashAtivo: boolean;
  notificarConteudoPronto: () => void;
}

const InitialLoadContext = createContext<InitialLoadContextValue>({
  splashAtivo: false,
  notificarConteudoPronto: () => {},
});

export const InitialLoadProvider: React.FC<{
  splashAtivo: boolean;
  notificarConteudoPronto: () => void;
  children: React.ReactNode;
}> = ({ splashAtivo, notificarConteudoPronto, children }) => (
  <InitialLoadContext.Provider value={{ splashAtivo, notificarConteudoPronto }}>
    {children}
  </InitialLoadContext.Provider>
);

export function useEstaNoSplashInicial(): boolean {
  return useContext(InitialLoadContext).splashAtivo;
}

export function useNotificarConteudoPronto(carregando: boolean): void {
  const { splashAtivo, notificarConteudoPronto } = useContext(InitialLoadContext);

  useEffect(() => {
    if (splashAtivo && !carregando) {
      notificarConteudoPronto();
    }
  }, [splashAtivo, carregando, notificarConteudoPronto]);
}
