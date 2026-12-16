# KriyaEkspor Design System (KISS Edition)

## Direction
Calm, uncluttered, mobile-ready workspace built for Indonesian wood/rattan workshop owners (e.g. Pak Suryo) who need fast, obvious daily tools without technical or academic jargon.

## Typography
- Single font: `Plus Jakarta Sans` (`400`, `500`, `600`, `700`) via `next/font/google`.
- Numbers use `tabular-nums` for clean vertical alignment.

## Color Tokens
- Canvas: `#F8FAFC` (clean slate white)
- Card Surface: `#FFFFFF` with `1px solid #E2E8F0`
- Subtle Surface: `#F1F5F9`
- Primary Ink: `#0F172A`
- Secondary Ink: `#475569`
- Muted Ink: `#64748B`
- Primary Accent: `#0F766E` (hover `#115E59`, soft `#F0FDFA`, border `#99F6E4`)
- Statuses:
  - Success: `#15803D` / bg `#F0FDF4` / border `#BBF7D0`
  - Warning: `#B45309` / bg `#FFFBEB` / border `#FDE68A`
  - Danger: `#B91C1C` / bg `#FEF2F2` / border `#FECACA`

## KISS Principles
- One clear primary button per view (`h-11` minimum touch target on forms and CTAs).
- Plain everyday Indonesian copy; zero academic metrics (`MOV-1..6`, `T0/M6/M12`) or technical acronyms (`RLS`, `LWW`, `PWA`, `STK-04`) exposed to workshop users.
- Role-scoped navigation: each actor sees only 3 to 5 screens relevant to their work.
- Flat hierarchy: no nested bordered cards inside cards, max 1 to 2 badges per item.
