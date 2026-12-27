"use client";

import { useState } from "react";

export function ExpandableDescription({ text, limit = 280, className = "" }: { text: string; limit?: number; className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const long = text.length > limit;
  const cut = text.lastIndexOf(" ", limit);
  const shown = long && !expanded ? `${text.slice(0, cut > limit * 0.7 ? cut : limit).trimEnd()}…` : text;
  return (
    <div className={className}>
      <p key={String(expanded)} className={`whitespace-pre-line ${expanded ? "collection-reveal" : ""}`}>{shown}</p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="mt-1.5 rounded text-sm font-bold text-red-400 transition-colors duration-200 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
