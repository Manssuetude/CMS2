# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Manssuétude CMS is a custom editorial Content Management System built with Next.js 15, React 19, TypeScript (strict), and Supabase/PostgreSQL. It serves a small internal team (~5–8 people) for a French intellectual association. Deployed on Vercel. The project is currently in **Phase 0** (architecture stabilization, no new product features).

## Commands

```bash
npm run dev           # Start dev server (localhost:3000)
npm run build         # Production build
npm run typecheck     # TypeScript strict check (primary correctness gate)
npm run lint          # ESLint (aliased to typecheck in some envs)
npm run format:check  # Prettier validation
npm run test          # Node unit tests (tests/**/*.test.mjs + *.test.ts via tsx)
npm run seed          # Seed DB from legacy content.js → Supabase
npm run db:check      # Verify Supabase connection
```

CI runs: `install → typecheck → lint → format:check → test → build`

## Architecture

The codebase enforces a strict layered architecture — dependency direction is always downward:

```
API Route / Page
  → Validation (lib/validation.ts, Zod)
  → Auth Check (lib/auth.ts, lib/permissions.ts)
  → Service (src/services/)          ← business logic, relations, SEO
      → Repository (src/repositories/) ← data access only, Supabase queries
          → Supabase (lib/db.ts)
```

**Components** (`src/components/`) have zero direct Supabase access and minimal logic. They receive data via props or hooks (`src/hooks/`).

**Repositories** are pure data access — no business decisions. One repository per entity.

**Services** own business logic: relational consistency, recommendations, SEO metadata. Services may call repositories; repositories must not call services.

**API routes** live in `src/app/api/` as Next.js Route Handlers. Each route validates input, checks auth, delegates to service/repository, and returns a standardized response via `lib/errors.ts`.

## Key Conventions

- **TypeScript strict mode** — no `any` without explicit justification; ESLint will reject it.
- **Prettier** — 120-char line width, trailing commas, double quotes. Run `format:check` before committing.
- **Path alias** — `@/*` maps to `src/*` (configured in tsconfig.json).
- **Test format** — tests are `.test.mjs` or `.test.ts` files under `tests/`, run with Node's built-in test runner (`.test.ts` executed via the `tsx` loader). Unit tests cover pure functions and validation only; imported modules must not have value imports through the `@/` alias (tsx does not resolve tsconfig paths) — so do not test modules that import Supabase. New tests must never introduce `any` (enforced by `architecture.test.mjs`).
- **CSS** — custom CSS in `src/styles/globals.css`, no Tailwind.
- **No circular dependencies** — components may only import from `types/`, `constants/`, `utils/`, and `hooks/`.

## Environment Variables

Copy `.env.example` to `.env.local`. Required vars:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_API_KEY`
- `RESEND_API_KEY`, `EMAIL_FROM` (expéditeur des invitations ; défaut `onboarding@resend.dev`)
- `ADMIN_INITIAL_EMAIL`, `ADMIN_INITIAL_PASSWORD`
- `NEXT_PUBLIC_SITE_URL`
- `CRON_SECRET` (protège `/api/cron/form-digest` — Vercel l'envoie automatiquement en en-tête sur les invocations cron)
- `WORKSPACE_API_URL`, `WORKSPACE_API_SECRET` (facultatives : transmission des demandes d'adhésion à l'Espace Bureau, voir `docs/CMS.md`)

## Database

SQL schema files are in `supabase/`: `schema.sql` (full schema — single source of truth, regenerated via `pg_dump` from production on 2026-08-24, replaces the former `schema.sql` + `cms-advanced.sql` pair), `storage.sql` (bucket). Main entities: Users, Roles, Pages, Themes, SubThemes, Productions, Events (formerly Activities), ActivityFormats, Projects, Dossiers, JournalEntries, Authors, Resources, Forms, FormSubmissions, SiteSettings, Media, AuditLogs.

**Migrations** dans `supabase/migrations/` (à exécuter dans Supabase, non lancées automatiquement) — dossier vidé après consolidation dans `schema.sql` : toute évolution du schéma à partir de maintenant démarre une nouvelle migration ici, puis doit être répercutée dans `schema.sql` et `docs/DATABASE.md`. Voir `docs/DATABASE.md`.

## Patterns établis

**ISR (revalidation)** — toutes les pages publiques ont `export const revalidate = 60`. Ne pas supprimer. Les éditions admin se propagent au front en <60s sans redéploiement.

**Images des pages** — `pageRepository.getPage(slug)` joint la table `resources` via `image_id` et renvoie `page.imageUrl` (URL absolue normalisée). Les pages publiques utilisent `page.imageUrl ?? "/assets/photos/hero-xxx.png"` comme fallback. Ne jamais hardcoder d'URL statique sans ce fallback.

**Recadrage d'image (non destructif)** — chaque emplacement peut cadrer une image **sans modifier le fichier** (les ressources sont partagées). Le cadrage est stocké par emplacement en jsonb (`pages.image_crop`, `pages.focus_image_crop`) au format `{ x, y, width, height, zoom }` (% — croppedArea de `react-easy-crop`) et appliqué en CSS à l'affichage : point focal `object-position` + zoom via la propriété CSS `scale` (composable avec un `transform` de survol). Éditeur admin réutilisable : `<ImageCropField>` (`src/components/media/ImageCropField.tsx`, bouton « Éditer l'image » → modale `react-easy-crop`) ; affichage : helper `cropToImageStyle` (`src/utils/imageCrop.ts`), utilisé côté public **et** dans l'aperçu admin (WYSIWYG). Ratios partagés dans `src/constants/imageAspects.ts`. Étendre à un nouvel emplacement = colonne `xxx_crop jsonb` + `<ImageCropField>` + `cropToImageStyle` sur son `<img>`.

**Thèmes & sous-thèmes** — les thèmes (`/themes`) sont les axes éditoriaux principaux. En cliquant sur un thème, le visiteur voit ses **sous-thèmes** (sujets traités sous ce thème, table `sub_themes`), pas directement des productions. Un sous-thème est optionnellement relié à 0, 1 ou plusieurs productions (table `sub_theme_productions`, many-to-many). Page publique sous-thème : `/themes/[slug]/[subThemeSlug]`. Gestion admin : `/admin/sousthemes` (CRUD, thème parent obligatoire) ; le lien vers les productions se gère depuis `/admin/productions` (sélecteur de sous-thèmes, groupé par thème). L'ancienne relation directe thème↔production (`theme_productions`) a été retirée.

**Lecture des productions par parties** — `productions.body` est découpé à chaque `<h2>` (« Titre 1 » du Word) par `splitIntoParts` (`utils/articleParts.ts`, pur, passe par `sanitizeHtml`). Un `<h2>` sans texte n'ouvre pas de partie ; une partie sans texte (image seule) est fusionnée avec la suivante ; le contenu avant le premier titre s'appelle « Introduction ». Partie 1 sur `/productions/[slug]`, les suivantes sur `/productions/[slug]/[partie]` (slug inconnu → redirection vers la partie 1). Rendu `ArticleReader` + `ArticlePartsNav` (colonne collante, barre dépliable < 900 px, fil d'Ariane réduit à un lien retour sur téléphone ; menu « Dans cet article » : sous-titres h3 de la partie ouverte seulement, via `buildPartsMenu` / `partMenuHeadings` qui masque un sous-titre identique au titre de la partie, sous-titre en cours suivi au défilement ; progression = lecture réelle `readingPercent(weights, index, fraction)` pondérée par `ArticlePart.weight`, fraction 0 au rendu serveur ; pas de bloc « Sommaire » dans le texte pour un article en plusieurs parties), données via `productionReadingService` (`buildProductionPageData`, réutilisé par l'aperçu). Toute production passe par `ArticleReader` (plus de liseuse PDF, `react-pdf` retiré) : sans `body`, page de secours (`utils/productionReading.ts` : en-tête, encadré « disponible en PDF » + bandeau `article-pdf-band`, ou chapô seul sans PDF). Titres du texte : h3 ≈ 1,45× le texte (police des titres), h4 ≥ texte en gras. Mise en page centrée : ≥ 1440 px parties | texte (760 px) | colonne outils `ArticleReadingTools` (PDF, temps restant, partager, citer ; règle `utils/readingTools.ts`) ; 900–1439 px parties | texte ; progression partagée par `ReadingProgressProvider` / `useReadingProgress` (`hooks/useReadingProgress.tsx`, un seul écouteur de défilement), temps restant `remainingReadingLabel`. Texte aligné à gauche. **PDF : téléchargement direct** via `GET /productions/[slug]/telecharger` (302 vers le Storage avec `download=Manssuétude - <titre court>.pdf`, 404 si inconnue / non publiée / sans PDF, `utils/productionDownload.ts`) ; l'URL du Storage n'est jamais transmise aux pages publiques (`pdfHref` seulement ; fichier direct dans l'aperçu admin).

**Productions : Word + PDF obligatoires** — le texte ne s'édite plus dans l'admin (l'ancienne page `/admin/productions/[id]/edit/contenu` redirige vers la fiche). Section « Fichiers de l'article » (`ProductionFilesPanel`) ; ajout/remplacement par la fenêtre en 3 étapes `ArticleFilesModal` (choisir → conversion → vérifier) : Word via ticket `/api/productions/import-docx/ticket` → Storage (`imports/`, supprimé après conversion) → `/api/productions/import-docx` (mammoth, `utils/docxImport.ts`, images vers la médiathèque, notes rangées en fin de partie) ; PDF vers la médiathèque, pages lues avec `pdfjs-dist` épinglé (`services/pdfClientService.ts`, worker `public/pdf.worker.min.mjs` à recopier si la version change). Rien n'est rattaché à la production avant « Enregistrer » (champs cachés `body`, `bodySourceName` ; colonnes `body_source_name`, `body_imported_at`). Règle de publication pure dans `utils/productionPublication.ts`, vérifiée côté serveur (fiche et bascule de statut de la liste) : passer en « Publié » exige Word et PDF ; une production déjà publiée sans l'un des deux reste modifiable avec un avertissement.

**Aperçus avant enregistrement** — `PagePreviewModal` (iframe, Ordinateur/Tablette/Mobile, Clair/Sombre) + `PagePreviewFrame` (contenu de l'iframe, rendu par une server action en lecture seule), protocole dans `constants/preview.ts`. Événements : `EventPreviewModal` + `/apercu/evenement` (`renderEventPreview`). Productions : `ProductionPreviewModal` (menu « Partie », liens de partie interceptés dans l'iframe) + `/apercu/production` (`renderProductionPreview`). La page d'aperçu doit importer le composant public rendu (manifeste client).

**Formulaires publics** — les CTA `FORM:join|project|content|partner|don|theme|activity` ouvrent `FormModal`. Les pages Activités/Thèmes/Projets ont une section « Proposer … » en bas (`ProposeSection`). Soumissions en DB (`form_submissions`) → `/admin/forms` (détail dépliable, filtres par type, export CSV, statut reçu → en cours → traité → archivé). Plus de pièce jointe.

**Annonces mises en avant** — table `announcements` (`/admin/annonces`) : bandeau au-dessus du header (layout public, `PublicChrome`), badge sur « Rejoindre », hero + chiffres clés + bloc final sur l'accueil, valeurs remplacées sur `/nous-rejoindre` si `applies_to_join_page`. En ligne si activée et `starts_at <= now < ends_at` (`announcementService.getLive`, logique pure dans `utils/announcements.ts`, ne lève jamais). Ce n'est pas un événement. Aperçu admin : `?apercu-annonce=<id>` sur `/` ou `/nous-rejoindre`, réécrit par le middleware vers `(apercu-annonce)` (dynamique, noindex) pour ne pas toucher au cache ISR. Chiffres clés : `site_settings.homepage_config.keyFigures`, édités dans `/admin/homepage`.

**Page /nous-rejoindre** — `JoinEditorial`, 8 sections fixes ; textes et photos dans `pages.content` (jsonb, `parseJoinPageContent` complète avec `constants/joinPage.ts`), éditeur dédié `/admin/pages/nous-rejoindre`. Une annonce ne fait que remplacer des valeurs (`joinSlots`) : ne jamais ajouter/retirer de section selon l'annonce (test `tests/joinPage.test.ts`).

**RBAC (rôles & permissions)** — le rôle vient de `users.role_key` (table `roles`, permissions JSONB `section:action`). `getSession()` renvoie `{ roleKey, isAdmin, permissions }`. Garde-fous : `requireRole` / `requireAdmin` / `requirePermission` (`lib/auth.ts`), `can()` (`lib/permissions.ts`), catalogue dans `constants/permissions.ts`. Enforcement : middleware (`x-pathname`) + layout admin + sidebar masquée. **Ne jamais réintroduire de rôle « admin » par défaut.** Détails : `docs/AUTH.md`.

**Thème sombre** — préférence système + bouton bascule (`ThemeToggle`, `data-theme`, choix mémorisé dans `localStorage` `ms-theme`, appliqué avant le premier rendu par le script du layout racine : pas de flash). Tokens `--ed-*` (public) et `src/styles/parts/tokens.css` (admin). Utiliser les tokens, pas de couleur en dur (surtout pas de `#fff` de fond → `var(--surface)`).

**Admin : aucune couleur en dur** — `src/styles/parts/admin-*.css` et `activation.css` ne contiennent ni hexadécimal, ni `rgb()`/`rgba()`/`hsl()` : uniquement des variables de `tokens.css`, chacune définie avec une valeur claire (`:root`) et une valeur sombre aux deux endroits (`:root[data-theme="dark"]` et `@media (prefers-color-scheme: dark)` / `:root:not([data-theme="light"])`). Garde-fou : `tests/adminColors.test.mjs` échoue sinon. Variables de l'admin : `--admin-bg`, `--admin-surface(-raised)`, `--admin-input-bg`, `--admin-search-bg`, `--admin-primary-*` (bouton principal orange foncé, AA), `--admin-accent-text` (texte orange lisible dans les deux thèmes), `--status-{published,draft,archived,info,warning,danger,success}-{bg,ink,line}`. Exceptions volontairement claires : le contenu de CKEditor (rendu du site, variables `--preview-*`) et les iframes d'aperçu (thème choisi dans l'aperçu). `--premium-black` est réservé aux aperçus du site.

**Pages non disponibles** — `MaintenanceNotice` (404, `/maintenance`, replis, `/history` vide) avec illustration éditoriale.

**Menu de l'admin** — regroupé (Tableau de bord, Contenus, Organisation, Pages du site, Réception et fichiers, Réglages replié par défaut), défini dans `constants/adminNav.ts`, règles pures dans `utils/adminNav.ts` (droits par rôle, sections vides masquées : Journal et Dossiers tant qu'ils sont vides, entrée active = préfixe le plus long). État des groupes mémorisé dans le navigateur. Compteurs (`dashboardRepository.getNavCounts`, formulaires non traités) chargés par le layout admin, jamais bloquants.

**Barre d'actions des fiches** — `<AdminFormBar>` (à placer dans le `<form>`) : état à gauche (« Modifications non enregistrées », « Tout est enregistré », blocage, erreur), statut / aperçu / Enregistrer à droite. Suivi des modifications et confirmation avant de quitter : `hooks/useUnsavedChanges.ts`. Utilisée par les fiches productions, événements, projets, annonces, thèmes, sous-thèmes et les éditeurs de pages.

**Fiches en onglets** — `<FormTabs>` / `<FormTabPanel>` (`role="tablist"`, ancre d'adresse `#onglet`, point orange si un champ du panneau est invalide ou si `issue`, ouverture automatique de l'onglet d'un champ invalide à l'enregistrement). Tous les panneaux restent dans le formulaire. Production : Essentiel, Fichiers de l'article, Thèmes et liens, Référencement. Événement : Essentiel, Description, Intervenants, Affiche et photos, Thèmes et liens, Référencement. En-tête commun `AdminFicheHeader` (statut, badges, « Dupliquer », « Voir sur le site », bandeau). Dupliquer : `services/duplicationService.ts` (copie en brouillon « Copie de … », slug unique ; un événement copié perd dates et photos de compte-rendu). Thèmes proposés : `themeRepository.listSelectableThemes(attachedIds)` (archivés masqués sauf déjà rattachés, `utils/themePicker.ts`) + `ThemeTreePicker` (sous-thèmes sous le thème coché). Référencement : `SeoFields` (compteur 60 caractères, aperçu Google). Événement passé sans photos ni documents : `utils/eventReport.ts`.

**Tableau de bord « À faire »** — règles pures dans `utils/todo.ts` (productions publiées sans Word / sans PDF, brouillons non modifiés depuis 30 jours, formulaires non traités, événements publiés passés sans photos ni documents ; catégorie vide masquée), testées dans `tests/todo.test.ts`. Données via `dashboardService` (`dashboardRepository.getDashboardSources`, colonnes légères : le texte des productions n'est pas rapatrié). « En ce moment sur le site » : annonce en ligne, prochain événement publié, événement du moment de l'accueil. Le compteur du menu « Tableau de bord » utilise `dashboardService.getTodoCount`.

**Médiathèque** — grille d'abord (recherche, filtres Tout / Images / Documents / Sans texte alternatif, `utils/mediaUsage.ts`), ajout par « + Ajouter des fichiers » ou glisser-déposer sur la page (envoi direct au Storage via `mediaClientService`), autres sources (lien vidéo, lien externe, Google Drive) repliées. Panneau de détail : texte alternatif modifiable (`updateMediaAltAction`), « Utilisé dans » (`mediaUsageService`, colonnes de référence seulement, les images placées dans les textes ne sont pas recherchées), copier le lien.

**Suppression des thèmes** — règle pure `utils/themeDeletion.ts` : refusée côté serveur tant que le thème a des sous-thèmes (`sub_themes.theme_id` en ON DELETE CASCADE) ; la fenêtre propose « Rattacher les sous-thèmes » (`subThemeRepository.moveSubThemes`) ou « Archiver le thème ». Sans sous-thème : confirmation avec le nombre d'événements et de projets retirés. `/themes/[slug]` inconnu redirige vers `/themes`.

**Admin — sections clés**

- `/admin/homepage` : texte, CTAs (libellé + lien), photo hero, sujet du moment (thème + photo), SEO
- `/admin/perca`, `/admin/history` : contenu riche (comme les articles)
- `/admin/pages` : photo hero des pages statiques
- `/admin/sousthemes` : sous-thèmes (sujets traités sous un thème) — thème parent, contenu éditorial, statut. Les productions sont reliées aux sous-thèmes (pas directement aux thèmes) depuis `/admin/productions`
- `/admin/annonces` : annonces mises en avant (dates, bandeau, hero, bloc final, Nous rejoindre, aperçu, duplication)
- `/admin/pages/nous-rejoindre` : textes et photos de /nous-rejoindre (éditeur dédié)
- `/admin/forms` : boîte de réception (À traiter / Traités / Tous, message complet, note interne `form_submissions.notes`, « Marquer comme traité », réponse `mailto:`, export CSV, réglages des notifications en bas). Helpers purs : `utils/formSubmission.ts`
- `/admin/users`, `/admin/roles`, `/admin/historique` : **admin only** (gestion RBAC + journal d'audit). Le nom « Journal » est réservé au futur Journal éditorial public (V2) — ne pas le réutiliser pour l'audit RBAC.
- Mise en avant accueil : étoile cliquable (thèmes / productions max 4 / activités max 3)
- Toute action « Enregistrer » redirige avec `?saved=1` → toast (`AdminToaster`)

**pageRepository — méthodes utiles**

- `getPage(slug)` — retourne page + `imageUrl` résolue (jointure resources)
- `updatePage(slug, fields)` — met à jour n'importe quel champ de la table `pages`

## Documentation

Detailed guides live in `docs/`:

- `ARCHITECTURE.md` — folder responsibilities and dependency rules
- `CODE_CONVENTIONS.md` — naming, import order, style rules
- `DESIGN_SYSTEM.md` — CSS/visual language guidelines
- `RESPONSIBILITY_MAP.md` — which layer owns which concern
- `DATABASE.md` — table schemas
- `WORKFLOWS.md` — Git branching and PR requirements
- `QUALITY_GATES.md` — definition of done
- `ENGINEERING_GUIDE.md` (à la racine du dépôt, pas dans `docs/`) — high-level principles and anti-patterns

## Action Log

After completing any significant action or group of actions, append an entry to `HISTORY.md` (project root, git-ignored). Each entry must include:

- The date (`YYYY-MM-DD`)
- A short summary of what was done and why
- The list of files created, modified, or deleted

Only log meaningful changes: new features, architectural decisions, refactors, configuration changes, schema updates. Skip trivial edits (typo fixes, minor reformatting).

## Git Commits

Never include `Co-Authored-By` or any Claude attribution in commit messages. Commits must only show the human author.

## Legacy Files

`index.html`, `app.js`, `content.js`, and `styles.css` at the root are the original vanilla prototype. They are preserved intentionally as reference and seed-data source. Do not delete or refactor them.
