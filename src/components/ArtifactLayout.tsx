import type { ReactNode } from "react";

interface ArtifactLayoutProps {
  title: string;
  description?: string;
  children: ReactNode;
}

/** Shared frame for interactive math artifacts. */
export function ArtifactLayout({
  title,
  description,
  children,
}: ArtifactLayoutProps) {
  return (
    <section className="mx-auto w-full max-w-7xl rounded-xl bg-[#191919] p-5">
      <header className="mb-4">
        <h2 className="text-lg font-medium tracking-tight text-[#efefef]">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-sm text-[#9c9c9c]">{description}</p>
        )}
      </header>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

interface MetricCardProps {
  label: ReactNode;
  value: ReactNode;
  highlight?: boolean;
}

export function MetricCard({
  label,
  value,
  highlight = false,
}: MetricCardProps) {
  return (
    <div
      className={`rounded-lg border px-3.5 py-2.5 transition-colors ${
        highlight ? "border-[#0F6E56]/60" : "border-white/10"
      }`}
    >
      <div className="text-xs text-[#9c9c9c]">{label}</div>
      <div className="mt-0.5 font-mono text-sm font-medium text-[#efefef]">
        {value}
      </div>
    </div>
  );
}
