import React from 'react';
import { sanitizarUrlSegura } from '@/src/utils/security';

/**
 * Links do rodapé — edite aqui quando quiser alterar ou adicionar URLs.
 */
const SITE_URL = 'https://estudandoleiseca.com.br';
const SITE_LABEL = 'estudandoleiseca.com.br';
const GITHUB_URL = 'https://github.com/andreyboas/leiseca';
const INSTAGRAM_URL = ''; // Adicione aqui o link do Instagram do Estudando Lei Seca (ex.: 'https://instagram.com/estudandoleiseca')

function GitHubIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      />
    </svg>
  );
}

function InstagramIcon() {
  return (
    <svg
      className="h-4 w-4 shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export const SiteFooter: React.FC = () => {
  const siteLink = sanitizarUrlSegura(SITE_URL);
  const githubLink = sanitizarUrlSegura(GITHUB_URL);
  const instagramLink = sanitizarUrlSegura(INSTAGRAM_URL);

  return (
    <footer className="print-hidden border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/80">
      <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        {/* Lado esquerdo: nome e link do site */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span className="font-semibold text-[var(--text-primary)]">
            Lei Seca - Estudo de Legislação
          </span>
          <span className="hidden sm:inline text-[var(--text-muted)]" aria-hidden="true">
            ·
          </span>
          {siteLink ? (
            <a
              href={siteLink}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent-primary)] hover:underline break-all"
            >
              {SITE_LABEL}
            </a>
          ) : (
            <span className="text-[var(--text-muted)] break-all">{SITE_LABEL}</span>
          )}
        </div>

        {/* Lado direito: GitHub e Instagram */}
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {githubLink && (
            <a
              href={githubLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <GitHubIcon />
              <span>GitHub</span>
            </a>
          )}

          {instagramLink ? (
            <a
              href={instagramLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
            >
              <InstagramIcon />
              <span>Instagram</span>
            </a>
          ) : (
            <span
              title="Link do Instagram do Estudando Lei Seca ainda não configurado"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]"
            >
              <InstagramIcon />
              <span>Instagram</span>
            </span>
          )}
        </div>
      </div>
    </footer>
  );
};
