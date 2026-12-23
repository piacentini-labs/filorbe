import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize from 'rehype-sanitize';
import { api } from '@/services/api';

/** Aperçu Markdown sans HTML brut ; liens interceptés → app:open-external ; images distantes bloquées (SECURITY.md §7). */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="md-body text-sm">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSanitize]}
        skipHtml
        components={{
          a: ({ href, children: c }) => (
            <a href={href} onClick={(e) => { e.preventDefault(); if (href) void api.app.openExternal({ url: href }); }}>{c}</a>
          ),
          img: ({ alt }) => <em className="text-slate-500">[image non chargée{alt ? ` : ${alt}` : ''}]</em>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}

/** Rend un extrait de recherche : les marqueurs \u0001…\u0002 deviennent des <mark> (aucun HTML interprété). */
export function Excerpt({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/);
  return <>{parts.map((p, i) => (p.startsWith('\u0001') ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>))}</>;
}
