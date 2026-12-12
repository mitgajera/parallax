import type { Metadata } from "next";

export const SITE_NAME = "Parallax";

export function pageMetadata(input: { title: string; description: string; path: string; absoluteTitle?: boolean }): Metadata {
  const fullTitle = input.absoluteTitle ? input.title : `${SITE_NAME} | ${input.title}`;
  return {
    title: input.absoluteTitle ? { absolute: input.title } : input.title,
    description: input.description,
    alternates: { canonical: input.path },
    openGraph: { type: "website", siteName: SITE_NAME, title: fullTitle, description: input.description, url: input.path },
    twitter: { card: "summary_large_image", title: fullTitle, description: input.description },
  };
}
