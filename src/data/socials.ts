import { SITE_CONFIG, type SocialProfile } from "../config/site.ts";

export type SocialRow = {
  icon: string;
  label: string;
  href: string;
  detail: string;
  isEmail: boolean;
  isInternal: boolean;
};

export type SocialsPageData = {
  title: string;
  lead: string;
  footerPrompt: string;
  footerLink: {
    text: string;
    href: string;
  };
};

type SocialRowMeta =
  | {
      label: string;
      isEmail: true;
    }
  | {
      label?: string;
      href?: string;
      description: string;
      isEmail?: false;
      isInternal?: boolean;
    };

const SOCIAL_ROW_META: Record<string, SocialRowMeta> = {
  email: {
    label: "Email",
    isEmail: true,
  },
  github: {
    description: "Code and experiments.",
  },
  linkedin: {
    description: "Work and professional conversations.",
  },
  instagram: {
    description: "Wildlife and macro photographs.",
  },
  code: {
    description: "CSS puzzles, solved for fun.",
  },
  goodreads: {
    label: "Library",
    href: "/library",
    description: "What I am reading.",
    isInternal: true,
  },
};

export const buildSocialsRows = (
  profiles: readonly SocialProfile[],
): readonly SocialRow[] =>
  profiles.map((profile) => {
    const meta = SOCIAL_ROW_META[profile.icon];
    if (!meta) {
      throw new Error(`Missing /socials copy for profile icon: ${profile.icon}`);
    }

    if (meta.isEmail) {
      return {
        icon: profile.icon,
        label: meta.label,
        href: profile.href,
        detail: profile.label,
        isEmail: true,
        isInternal: true,
      };
    }

    return {
      icon: profile.icon,
      label: meta.label ?? profile.label,
      href: meta.href ?? profile.href,
      detail: meta.description,
      isEmail: false,
      isInternal: Boolean(meta.isInternal),
    };
  });

/**
 * Single source of truth for /socials copy.
 * Profile labels, hrefs, and icons come from SITE_CONFIG.socials,
 * with Goodreads routed to the on-site /library page.
 */
export const SOCIALS_PAGE: SocialsPageData = {
  title: "Socials",
  lead: "Where else to find me.",
  footerPrompt: "Want to start a conversation?",
  footerLink: {
    text: "Contact",
    href: "/contact",
  },
};

export const SOCIALS_ROWS: readonly SocialRow[] = buildSocialsRows(
  SITE_CONFIG.socials,
);
