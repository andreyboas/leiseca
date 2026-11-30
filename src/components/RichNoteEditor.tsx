import { Bold, Check, Italic, List, ListOrdered, Plus, Tag as TagIcon, Trash2, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/src/db/database';
import { useLeiSecaStore } from '@/src/store/useLeiSecaStore';
import { extrairTextoDeHtmlSeguro, sanitizarHtmlSeguro } from '@/src/utils/security';
import { MAX_TAGS_USUARIO, obterCorTagSegura } from '@/src/utils/studyHelpers';

interface RichNoteEditorProps {
  conteudoInicialHtml: string;
  jurisprudenciaInicial?: string;
  tagsIniciais: string[];
  trechoSelecionado?: string;
  onSalvar: (dados: {
    conteudoHtml: string;
    conteudoTexto: string;
    jurisprudencia?: string;
    tags: string[];
  }) => Promise<void>;
  onExcluir?: () => Promise<void>;
  onCancelar?: () => void;
  autosave?: boolean;
}

export const RichNoteEditor: React.FC<RichNoteEditorProps> = ({
  conteudoInicialHtml,
  jurisprudenciaInicial = '',
  tagsIniciais,
  trechoSelecionado,
  onSalvar,
  onExcluir,
  onCancelar,
  autosave = false,
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const { navegarPara, definirAbaConfiguracoes } = useLeiSecaStore();
  const tagsGerenciadas = useLiveQuery(() => db.tags.orderBy('nome').toArray(), []) ?? [];
  const mapaTagsGerenciadas = useMemo(
    () => new Map(tagsGerenciadas.map((t) => [t.nome.trim().toLowerCase(), t])),
    [tagsGerenciadas]
  );
  const [jurisprudencia, setJurisprudencia] = useState(jurisprudenciaInicial);
  const [tags, setTags] = useState<string[]>(tagsIniciais);
  const [novaTag, setNovaTag] = useState('');
  const [avisoLimiteTag, setAvisoLimiteTag] = useState(false);
  const [statusSalvo, setStatusSalvo] = useState<'ocioso' | 'salvando' | 'salvo'>('ocioso');

  useEffect(() => {
    const htmlSeguro = sanitizarHtmlSeguro(conteudoInicialHtml);
    if (editorRef.current && editorRef.current.innerHTML !== htmlSeguro) {
      editorRef.current.innerHTML = htmlSeguro;
    }
  }, [conteudoInicialHtml]);

  const executarComando = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
    if (autosave) dispararAutosave();
  };

  const handlePasteSeguro = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlColado = e.clipboardData.getData('text/html');
    const textoPlano = e.clipboardData.getData('text/plain');
    if (htmlColado) {
      const seguro = sanitizarHtmlSeguro(htmlColado);
      if (seguro) {
        document.execCommand('insertHTML', false, seguro);
      } else if (textoPlano) {
        document.execCommand('insertText', false, textoPlano);
      }
    } else if (textoPlano) {
      document.execCommand('insertText', false, textoPlano);
    }
    if (autosave) dispararAutosave();
  };

  const extrairTexto = (html: string) => extrairTextoDeHtmlSeguro(html);

  const timerRef = useRef<number | null>(null);

  const dispararAutosave = () => {
    if (!autosave) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setStatusSalvo('salvando');
    timerRef.current = window.setTimeout(async () => {
      const html = sanitizarHtmlSeguro(editorRef.current?.innerHTML || '');
      const texto = extrairTexto(html);
      if (!texto && !jurisprudencia.trim()) {
        setStatusSalvo('ocioso');
        return;
      }
      await onSalvar({
        conteudoHtml: html,
        conteudoTexto: texto,
        jurisprudencia: jurisprudencia.trim() || undefined,
        tags,
      });
      setStatusSalvo('salvo');
    }, 550);
  };

  const persistirTagsAutosave = (atualizadas: string[]) => {
    if (!autosave) return;
    const html = sanitizarHtmlSeguro(editorRef.current?.innerHTML || '');
    void onSalvar({
      conteudoHtml: html,
      conteudoTexto: extrairTexto(html),
      jurisprudencia: jurisprudencia.trim() || undefined,
      tags: atualizadas,
    });
  };

  const alternarTagGerenciada = (nomeTag: string) => {
    setAvisoLimiteTag(false);
    const jaTem = tags.some((t) => t.toLowerCase() === nomeTag.toLowerCase());
    const atualizadas = jaTem
      ? tags.filter((t) => t.toLowerCase() !== nomeTag.toLowerCase())
      : [...tags, nomeTag].slice(0, MAX_TAGS_USUARIO);
    setTags(atualizadas);
    persistirTagsAutosave(atualizadas);
  };

  const adicionarTag = () => {
    const limpa = novaTag.trim().slice(0, 40);
    if (!limpa) return;
    setAvisoLimiteTag(false);
    const ehTagNova = !mapaTagsGerenciadas.has(limpa.toLowerCase());
    if (ehTagNova && tagsGerenciadas.length >= MAX_TAGS_USUARIO) {
      setAvisoLimiteTag(true);
      return;
    }
    if (!tags.some((t) => t.toLowerCase() === limpa.toLowerCase())) {
      const atualizadas = [...tags, limpa].slice(0, MAX_TAGS_USUARIO);
      setTags(atualizadas);
      setNovaTag('');
      persistirTagsAutosave(atualizadas);
    } else {
      setNovaTag('');
    }
  };

  const removerTag = (t: string) => {
    setAvisoLimiteTag(false);
    const atualizadas = tags.filter((x) => x !== t);
    setTags(atualizadas);
    persistirTagsAutosave(atualizadas);
  };

  const handleSalvarManual = async (e: React.FormEvent) => {
    e.preventDefault();
    const html = sanitizarHtmlSeguro(editorRef.current?.innerHTML || '');
    const texto = extrairTexto(html);
    if (!texto && !jurisprudencia.trim()) return;
    setStatusSalvo('salvando');
    await onSalvar({
      conteudoHtml: html,
      conteudoTexto: texto,
      jurisprudencia: jurisprudencia.trim() || undefined,
      tags,
    });
    setStatusSalvo('salvo');
  };

  return (
    <form onSubmit={handleSalvarManual} className="space-y-2.5">
      {trechoSelecionado && (
        <div className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-xs text-[var(--text-secondary)] italic line-clamp-2">
          “{trechoSelecionado}”
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => executarComando('bold')}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="Negrito"
              aria-label="Negrito"
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executarComando('italic')}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="Itálico"
              aria-label="Itálico"
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executarComando('insertUnorderedList')}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="Lista com marcadores"
              aria-label="Lista com marcadores"
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => executarComando('insertOrderedList')}
              className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
              title="Lista numerada"
              aria-label="Lista numerada"
            >
              <ListOrdered className="h-3.5 w-3.5" />
            </button>
          </div>

          {statusSalvo !== 'ocioso' && (
            <span className="text-xs text-[var(--text-muted)]">
              {statusSalvo === 'salvando' ? 'Salvando...' : 'Salvo'}
            </span>
          )}
        </div>

        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={dispararAutosave}
          onPaste={handlePasteSeguro}
          aria-label="Conteúdo da anotação"
          className="min-h-[84px] max-h-48 overflow-y-auto px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
        />
      </div>

      <div>
        <input
          type="text"
          value={jurisprudencia}
          onChange={(e) => {
            setJurisprudencia(e.target.value);
            if (autosave) dispararAutosave();
          }}
          placeholder="Jurisprudência ou súmula relacionada (opcional)"
          className="w-full rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)]"
        />
      </div>

      <div className="space-y-1.5">
        {tagsGerenciadas.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {tagsGerenciadas.map((tGer) => {
              const ativa = tags.some(
                (t) => t.trim().toLowerCase() === tGer.nome.trim().toLowerCase()
              );
              return (
                <button
                  key={tGer.id}
                  type="button"
                  onClick={() => alternarTagGerenciada(tGer.nome)}
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs transition-colors cursor-pointer ${
                    ativa
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)]/10 font-medium text-[var(--text-primary)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                  }`}
                  title={ativa ? `Remover #${tGer.nome}` : `Aplicar #${tGer.nome}`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: obterCorTagSegura(tGer.cor) }}
                  />
                  <span>#{tGer.nome}</span>
                  {ativa && <Check className="h-2.5 w-2.5 text-[var(--accent-primary)]" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}

        {tags.some((t) => !mapaTagsGerenciadas.has(t.trim().toLowerCase())) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {tags
              .filter((t) => !mapaTagsGerenciadas.has(t.trim().toLowerCase()))
              .map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => removerTag(tag)}
                  className="inline-flex items-center gap-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-0.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  title="Remover tag"
                >
                  <span>#{tag}</span>
                  <X className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              ))}
          </div>
        )}

        <div className="flex gap-1.5">
          <input
            type="text"
            maxLength={40}
            value={novaTag}
            onChange={(e) => {
              setNovaTag(e.target.value);
              if (avisoLimiteTag) setAvisoLimiteTag(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                adicionarTag();
              }
            }}
            placeholder={
              tagsGerenciadas.length >= MAX_TAGS_USUARIO
                ? 'Limite de 5 tags atingido (selecione acima)'
                : 'Nova tag (ex: prova OAB, revisar)'
            }
            className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={adicionarTag}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Tag
          </button>
        </div>

        {avisoLimiteTag && (
          <p className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-amber-700 dark:text-amber-300">
            <span>Limite de {MAX_TAGS_USUARIO} tags atingido.</span>
            <button
              type="button"
              onClick={() => {
                definirAbaConfiguracoes('tags');
                navegarPara('configuracoes');
              }}
              className="inline-flex items-center gap-1 font-medium text-[var(--accent-primary)] hover:underline cursor-pointer"
            >
              <TagIcon className="h-3 w-3" aria-hidden="true" />
              Gerenciar tags
            </button>
          </p>
        )}
      </div>

      <div className="flex items-center justify-between pt-1">
        <div className="flex items-center gap-2">
          {onExcluir && (
            <button
              type="button"
              onClick={onExcluir}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Excluir
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onCancelar && (
            <button
              type="button"
              onClick={onCancelar}
              className="rounded-lg px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] cursor-pointer"
            >
              Cancelar
            </button>
          )}
          {!autosave && (
            <button
              type="submit"
              className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 cursor-pointer whitespace-nowrap"
            >
              Salvar anotação
            </button>
          )}
        </div>
      </div>
    </form>
  );
};
