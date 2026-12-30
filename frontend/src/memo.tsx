import React, { createContext, memo, useContext, useEffect, useRef } from 'react';
import Markdown, { type Components } from 'react-markdown';

type HastNode = { type: string; tagName?: string; value?: string; children?: HastNode[] };

// A hard break (two spaces or a backslash before Enter) becomes <br> and a newline. Memo
// paragraphs keep newlines (white-space: pre-line), so that newline goes, or it breaks twice.
const singleBreaks = () => (tree: HastNode) => {
  const walk = (node: HastNode) =>
    node.children?.forEach((child, i, all) => {
      if (child.type === 'text' && all[i - 1]?.tagName === 'br' && child.value !== undefined)
        child.value = child.value.replace(/^\n/, '');
      walk(child);
    });
  walk(tree);
};

// The image addresses the deployed page may load: its own and the avatar hosts of `img-src` in frontend/nginx.conf.
const imageOrigins = ['https://lh3.googleusercontent.com', 'https://avatars.githubusercontent.com'];
const canLoad = (src: string) => {
  try {
    const { origin } = new URL(src, window.location.href);
    return origin === window.location.origin || imageOrigins.includes(origin);
  } catch {
    return false;
  }
};

const InLink = createContext(false);

// An image the policy blocks would only show as broken, so it is a link to it instead (#788). Inside a link it is its
// text, since a link cannot hold another one.
function MemoImage({ src, alt }: { src?: unknown; alt?: string | undefined }) {
  const inLink = useContext(InLink);
  if (typeof src !== 'string' || !src) return <>{alt}</>;
  if (canLoad(src)) return <img src={src} alt={alt ?? ''} />;
  if (inLink) return <>{alt || src}</>;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer">
      {alt || src}
    </a>
  );
}

// These stay the same objects on every render (#776): a new component function is a new element type to React, which
// would replace every link and drop its focus and its tabindex.
const rehypePlugins = [singleBreaks];
const components: Components = {
  // Links leave the app in a new tab, so an unsaved form is not lost. A link or image
  // whose address the URL check emptied is left as its text.
  a: ({ href, children }) =>
    href ? (
      <a href={href} target="_blank" rel="noopener noreferrer">
        <InLink.Provider value>{children}</InLink.Provider>
      </a>
    ) : (
      <>{children}</>
    ),
  img: ({ src, alt }) => <MemoImage src={src} alt={alt} />,
};

// A study log memo written in Markdown (#16). HTML in the memo is shown as text, never rendered,
// and react-markdown's default URL check empties javascript: and other unsafe links.
// `clamp` keeps a list entry to its first few lines, like the plain memo before.
export const Memo = memo(function Memo({ text, clamp = false }: { text: string; clamp?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // A clamped memo hides its overflow with CSS but the links in the hidden part would stay in the
  // tab order; they leave it while they are cut off, and come back when the box grows.
  useEffect(() => {
    const element = box.current;
    if (!element || !clamp) return;
    const update = () => {
      const visible = element.clientHeight;
      element.querySelectorAll('a').forEach((link) => {
        if (visible > 0 && link.offsetTop >= visible) link.setAttribute('tabindex', '-1');
        else link.removeAttribute('tabindex');
      });
    };
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [text, clamp]);
  return (
    <div ref={box} className={clamp ? 'memo clamp' : 'memo'}>
      <Markdown rehypePlugins={rehypePlugins} components={components}>
        {text}
      </Markdown>
    </div>
  );
});
