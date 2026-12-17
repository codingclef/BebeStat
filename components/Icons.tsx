import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {children}
    </svg>
  );
}

export function HomeIcon(props: IconProps) {
  return <IconBase {...props}><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/></IconBase>;
}

export function TimelineIcon(props: IconProps) {
  return <IconBase {...props}><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><circle cx="3.5" cy="6" r=".8" fill="currentColor" stroke="none"/><circle cx="3.5" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="3.5" cy="18" r=".8" fill="currentColor" stroke="none"/></IconBase>;
}

export function AnalysisIcon(props: IconProps) {
  return <IconBase {...props}><path d="M4 4v16h16M8 15v-4m5 4V5m5 10V8"/></IconBase>;
}

export function RecordIcon(props: IconProps) {
  return <IconBase {...props}><path d="M9 5H5v16h14V5h-4M9 3h6v4H9zM9 14h6m-3-3v6"/></IconBase>;
}

export function SettingsIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z"/></IconBase>;
}

export function ClockIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></IconBase>;
}

export function BottleIcon(props: IconProps) {
  return <IconBase {...props}><path d="M9 3h6"/><path d="M10 3v4l-2 2v11h8V9l-2-2V3"/><path d="M8 12h8"/></IconBase>;
}

export function SpoonIcon(props: IconProps) {
  return <IconBase {...props}><ellipse cx="15.9" cy="7.8" rx="3.5" ry="5" transform="rotate(44 15.9 7.8)"/><path d="m13 11-8 8a1.4 1.4 0 0 0 2 2l8-8"/></IconBase>;
}

export function DropIcon(props: IconProps) {
  return <IconBase {...props}><path d="M12 2S6 9 6 14a6 6 0 0 0 12 0c0-5-6-12-6-12Z"/></IconBase>;
}

export function DiaperIcon(props: IconProps) {
  return <IconBase {...props}><path d="M5 5c1.5 2 2 4.3 2 7 0 3-1 5.3-3 7h16c-2-1.7-3-4-3-7 0-2.7.5-5 2-7"/><path d="M7 12c1.6.8 3.3 1.2 5 1.2s3.4-.4 5-1.2"/></IconBase>;
}

export function CheckIcon(props: IconProps) {
  return <IconBase {...props}><path d="m5 12 4 4L19 6"/></IconBase>;
}

export function ChevronIcon(props: IconProps) {
  return <IconBase {...props}><path d="m8 10 4 4 4-4"/></IconBase>;
}

export function MoonIcon(props: IconProps) {
  return <IconBase {...props}><path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/></IconBase>;
}

export function SunIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></IconBase>;
}

export function SystemThemeIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M15.5 8.5a3.5 3.5 0 0 1-4 4 3.5 3.5 0 1 0 4-4Z"/></IconBase>;
}

export function ArrowLeftIcon(props: IconProps) {
  return <IconBase {...props}><path d="m15 18-6-6 6-6"/></IconBase>;
}

export function PlusIcon(props: IconProps) {
  return <IconBase {...props}><path d="M12 5v14M5 12h14"/></IconBase>;
}

export function SproutIcon(props: IconProps) {
  return <IconBase {...props}><path d="M12 21v-9"/><path d="M12 14c-4.5 0-7-2.5-7-7 4.5 0 7 2.5 7 7Z"/><path d="M12 11c0-4.5 2.5-7 7-7 0 4.5-2.5 7-7 7Z"/></IconBase>;
}
