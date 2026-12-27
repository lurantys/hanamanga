import type { ReactNode } from "react";

function icon(children: ReactNode, filled = false) {
  return function PlayerIcon({ className = "h-5 w-5" }: { className?: string }) {
    return (
      <svg
        viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke={filled ? "none" : "currentColor"}
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden
      >
        {children}
      </svg>
    );
  };
}

export const PlayIcon = icon(<path d="M7.5 4.6c0-1 1.1-1.6 2-1.1l11 6.9c.8.5.8 1.7 0 2.2l-11 6.9c-.9.5-2-.1-2-1.1z" transform="translate(-1 .5)" />, true);
export const PauseIcon = icon(<><rect x="5.5" y="4" width="4.5" height="16" rx="1.4" /><rect x="14" y="4" width="4.5" height="16" rx="1.4" /></>, true);
export const ReplayIcon = icon(<><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></>);
export const NextIcon = icon(<><path d="M5 5.2c0-1 1.1-1.5 1.9-1l9 6.8c.7.5.7 1.5 0 2l-9 6.8c-.8.5-1.9 0-1.9-1z" /><rect x="17.5" y="4" width="2.6" height="16" rx="1.2" /></>, true);
export const PrevIcon = icon(<><path d="M19 5.2c0-1-1.1-1.5-1.9-1l-9 6.8c-.7.5-.7 1.5 0 2l9 6.8c.8.5 1.9 0 1.9-1z" /><rect x="3.9" y="4" width="2.6" height="16" rx="1.2" /></>, true);
export const VolumeIcon = icon(<><path d="M11 5 6.5 9H3v6h3.5L11 19z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>);
export const VolumeLowIcon = icon(<><path d="M11 5 6.5 9H3v6h3.5L11 19z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /></>);
export const MutedIcon = icon(<><path d="M11 5 6.5 9H3v6h3.5L11 19z" /><path d="m16 9.5 5 5M21 9.5l-5 5" /></>);
export const SubtitlesIcon = icon(<><rect x="2.5" y="4.5" width="19" height="15" rx="3" /><path d="M6.5 14.5H12M15 14.5h2.5M6.5 11H9M12 11h5.5" /></>);
export const SettingsIcon = icon(<><path d="M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.2a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.8l-.2.3a2 2 0 0 0 .7 2.8l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.8l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7v.2a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.8v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.8l-.2-.3a2 2 0 0 0-2.7-.8l-.2.1a2 2 0 0 1-2 0l-.4-.2a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>);
export const FullscreenIcon = icon(<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />);
export const ExitFullscreenIcon = icon(<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3" />);
export const PipIcon = icon(<><path d="M21 10V6.5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h4" /><rect x="12.5" y="13" width="9" height="6.5" rx="1.5" fill="currentColor" /></>);
export const TheaterIcon = icon(<rect x="2.5" y="6" width="19" height="12" rx="2.5" />);
export const DefaultViewIcon = icon(<><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M15.5 5v14" /></>);
export const EpisodesIcon = icon(<><rect x="3" y="9" width="14" height="11" rx="2" /><path d="M7 5.5h12a2 2 0 0 1 2 2V16" /></>);
export const GaugeIcon = icon(<><path d="M4.5 18.5a9.5 9.5 0 1 1 15 0" /><path d="m12 14 4-5" /></>);
export const SlidersIcon = icon(<path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5" />);
export const SparkleIcon = icon(<><path d="M11 4.5 12.8 9.7 18 11.5l-5.2 1.8L11 18.5l-1.8-5.2L4 11.5l5.2-1.8z" /><path d="M19 3v4M17 5h4M19 17v4M17 19h4" /></>);
export const AudioIcon = icon(<path d="M4 10v4M8 6.5v11M12 4v16M16 8v8M20 10.5v3" />);
export const ServerIcon = icon(<><rect x="3" y="4" width="18" height="7" rx="2" /><rect x="3" y="13" width="18" height="7" rx="2" /><path d="M7 7.5h.01M7 16.5h.01" /></>);
export const KeyboardIcon = icon(<><rect x="2.5" y="6" width="19" height="12" rx="2.5" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8" /></>);

export function SeekIcon({ direction, className = "h-6 w-6" }: { direction: 1 | -1; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <g transform={direction === 1 ? undefined : "matrix(-1 0 0 1 24 0)"}><path d="M20.5 12.5A8.5 8.5 0 1 1 12 4h4" /><path d="M13.5 1.2 16.4 4l-2.9 2.8" /></g>
      <text x="12" y="15.7" textAnchor="middle" fontSize="8.2" fontWeight="800" fill="currentColor" stroke="none">10</text>
    </svg>
  );
}
