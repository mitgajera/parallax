import Link from "next/link";
import { type ReactNode, useId } from "react";
import { Icon } from "@/components/app/icons";

export function Card({ title, link, className, children }: { title: string; link?: readonly [label: string, href: string]; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={`pf-card${className ? ` ${className}` : ""}`} aria-labelledby={id}>
      <header className="pf-ch">
        <h2 id={id}>{title}</h2>
        {link && (
          <Link className="pf-more" href={link[1]}>
            {link[0]}
            <Icon name="arrow" />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

export function SkelLines({ n = 3 }: { n?: number }) {
  return (
    <div className="pf-sk" aria-busy="true" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => (
        <i key={i} />
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="pf-empty">{children}</p>;
}
