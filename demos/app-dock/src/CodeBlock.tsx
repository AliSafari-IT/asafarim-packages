import { useState } from "react";

export function CodeBlock({ title, code }: { title: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The clipboard can be blocked. The code can still be selected.
    }
  };

  return (
    <div className="code">
      <div className="code-bar">
        <span>{title}</span>
        <button type="button" onClick={copy} aria-label={`Copy the ${title} code`}>
          {copied ? "copied" : "copy"}
        </button>
      </div>
      <pre tabIndex={0}>{code}</pre>
    </div>
  );
}
