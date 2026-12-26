# Design system

**Idea:** a well-kept guest house: roof green, clean linen, one marigold. Marigold means "this needs you" and nothing else.

## Tokens (`app/globals.css`)
| Use | Class |
|---|---|
| Page, panel, recessed | `bg-bg` `bg-surface` `bg-sunken` |
| Text, secondary text | `text-ink` `text-muted` |
| Divider, control border | `border-border` `border-control` |
| Action, selection | `bg-primary text-on-primary`, `text-primary`, `bg-primary-soft` |
| Needs you | `bg-attention text-on-attention`, `bg-attention-soft text-attention-ink` |
| Good, problem, neutral info | `positive` `critical` `info`, each with `-soft`; text uses the base name |

Never use raw palette colours (`slate-500`, `blue-600`) or hex in new code. Dark mode comes from the tokens; don't write `dark:` colours.

## Type
Hanken Grotesk everywhere. Page title `text-2xl font-semibold`; section title `text-base font-semibold`; body `text-sm` on desktop, `text-base` for inputs on phones; smallest `text-xs`. Figures use `tabular`. Sentence case. No uppercase labels or eyebrows.

## Shape and space
Controls `rounded-md`, panels `rounded-lg`. Panels have a border, no shadow; only things that float (dialog, menu) have a shadow. No card inside a card. No side stripes. Touch targets 44px (`min-h-11`).

## Components (`app/components/ui`)
Import from `components/ui`. `Button`, `LinkButton`, `Field` + `Input`/`Select`/`Textarea`, `Status`, `PageHeader`, `Panel`, `DataList`, `Dialog`, `Notice`, `EmptyState`, `ErrorState`, `Skeleton`, `Money`. If one lacks something, extend it there.

## Patterns
- **Lists:** `DataList` is a table from 768px and tappable rows below. Never a sideways-scrolling table on a phone.
- **Loading** is a skeleton in the shape of the content; **errors** say what failed and offer "Try again"; **empty** says what goes here and the one next step.
- **Dialogs** only for short, focused tasks. Details open as a page or panel.
- **Numbers** always say their period and what they count. No rows of big-number cards.
- **Dates** via `lib/format`; money via `Money`. Never build a date with `toISOString()`; use `lib/dates`.

## Words
Plain English for a busy owner. Buttons say what happens ("Send quote", not "Submit"). "Extras" not "packages", "Sign in" not "Log in". Never say "confirmed" about a pending booking.
