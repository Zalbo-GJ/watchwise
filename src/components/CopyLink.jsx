import { useState } from "react";
import { FiCheck, FiLink } from "react-icons/fi";
import { copyText, shareUrl } from "../social/share";

// Shows a share link with a copy button that confirms for a moment.
function CopyLink({ path, label = "Copy link" }) {
  const [copied, setCopied] = useState(false);
  const url = shareUrl(path);
  const copy = async () => {
    if (await copyText(url)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };
  return (
    <div className="copy-link">
      <input readOnly value={url} aria-label="Share link" onFocus={(e) => e.target.select()} />
      <button type="button" className="btn btn-primary" onClick={copy}>
        {copied ? <FiCheck aria-hidden="true" /> : <FiLink aria-hidden="true" />}
        {copied ? "Copied" : label}
      </button>
      <span className="sr-only" role="status">{copied ? "Link copied" : ""}</span>
    </div>
  );
}

export default CopyLink;
