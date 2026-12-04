# Hermes V2 — guide d'implémentation

Version du 4 décembre 2026. Ce guide se suit phase par phase avec le modèle qui code. Il remplace, pour l'interface, le plan V1. La base V1 (migrations 0001 à 0004) reste en place.

Référence visuelle : la maquette « Hermes V2 — maquette » (8 écrans) et ses fichiers dans `design/maquette/`. En cas de doute sur un style, le fichier de maquette fait foi.

---

## 0. Comment utiliser ce guide

À chaque phase, donner au modèle : ce guide, le dépôt, et la consigne « Réalise la phase N du guide V2. Ne touche à rien d'autre. Termine par la liste de ce qui a changé et par le scénario de test de la phase. »

Règles pour le modèle :

- Une phase = une branche = un déploiement de prévisualisation Vercel. On ne passe à la suivante que si le scénario de test est validé.
- Toute règle d'accès est vérifiée en base (RLS ou fonction), puis seulement reflétée dans l'interface.
- Les changements de base passent par un nouveau fichier `supabase/migrations/000N_*.sql`. Ne jamais modifier une migration déjà exécutée.
- Lancer `npx tsc --noEmit` avant chaque livraison. Quand il passe, retirer `typescript.ignoreBuildErrors` de `next.config.ts` (phase 1).
- Choix non couvert par ce guide : prendre l'option la plus simple et la noter dans `DECISIONS.md`.

## 1. État de départ

- En ligne : https://hermes-q4eh.vercel.app (Next.js 15, Supabase, Vercel). Connexion par code e-mail, push, relances, fichiers, bilan.
- Fait pour la V2 et déjà testé sur une base locale : `supabase/migrations/0005_v2.sql` (section 5).
- À faire : toute l'interface V2, la synchronisation des calendriers, l'agenda d'équipe.

## 2. Système de design

Ton : sérieux, sobre, lisible. Une seule couleur vive à la fois, réservée aux missions et aux pôles.

### Couleurs

| Rôle | Valeur |
|---|---|
| Encre (textes, bandeau, bouton principal, barre latérale) | `#14213D` |
| Fond de page | `#EEF1F6` |
| Carte | `#FFFFFF` |
| Texte secondaire | `#56607A` |
| Filets, pistes vides, cours | `#C9D0DD` |
| Accent et sélection | `#2F5BEA` ; fond de sélection `#E4EAFB` |
| Retard | texte `#A81C2B`, fond `#FBE9EB`, trait `#D62839` |
| En cours | texte `#1E3FA8`, fond `#E4EAFB` |
| À valider, à revoir | texte `#7A4A00`, fond `#FFF1D6` |
| Validé | texte `#12663F`, fond `#DDF3E9` |
| Couleurs de mission et de pôle | `#2F5BEA` `#E8731A` `#1E9E6A` `#7B4BD6` `#0E8FA8` `#C2410C` |
| Sur fond encre | texte `#FFFFFF`, secondaire `#D5DBEA`, filet `#5A6788`, item actif `#27365F` |

La couleur d'une mission vient de `missions.color` et ne change jamais d'un écran à l'autre. Le rouge est réservé au retard.

### Typographie

- Police unique : Archivo (variable, axes largeur et graisse), via `next/font/google`.
- Titres d'écran : Archivo étroit (`font-stretch: 68%`), graisse 800. 34 px sur téléphone, 38 px sur ordinateur, interligne 1.
- Titres de carte : 17 px, graisse 700. Corps : 15 px. Secondaire : 13 à 14 px. Jamais sous 12 px.
- Pas de capitales pour les libellés.

### Formes et composants

- Rayon 6 px partout (4 px pour les étiquettes). Carte : fond blanc, ombre `0 1px 0 #C9D0DD, 0 6px 16px rgba(20,33,61,.08)`, sans bordure.
- Bouton principal : fond encre, texte blanc, 48 px de haut. Un seul par écran.
- Bouton secondaire : fond blanc, bordure encre 2 px, 44 px. Lien d'action : texte souligné, graisse 700, zone tactile 44 px.
- Étiquette de statut : rectangle 4 px, fond et texte de la table ci-dessus. Le statut est toujours écrit, jamais porté par la couleur seule.
- Bandeau (téléphone) : fond encre, nom « Hermes », titre d'écran, une phrase d'état, une action à droite.
- Zone de dépôt : bordure pointillée 2 px ; active : bordure `#2F5BEA`, fond `#E4EAFB`.
- **Trajet de mission** (composant central, `components/route.tsx`) : piste grise de 4 px ; partie écoulée dans la couleur de la mission ; point rond au départ (jour où la mission a été confiée) ; carré encre à l'arrivée (échéance) ; anneau blanc bordé de la couleur à la position d'aujourd'hui. En retard : trait plein rouge, sans anneau. Position = `(maintenant − confiée) / (échéance − confiée)`, bornée à 0–100 %.

### Animations

- Bibliothèques : `@dnd-kit/core` pour le glisser-déposer (souris, tactile, clavier), `motion` pour les transitions.
- Carte saisie : ombre portée plus forte et contour accent, sans rotation. Les autres cartes se replacent en 150 à 200 ms.
- Dépôt réussi : la carte glisse vers sa cible (200 ms), puis un message fixe en bas confirme (« Mission confiée à Zack »).
- Ouverture d'un pôle : hauteur animée (200 ms). Respecter `prefers-reduced-motion`.

### Textes

- Tutoiement, phrases courtes, sans humour ni exclamation.
- Vocabulaire fixe : **confier** une mission, **rendre**, **valider**, **demander une correction**, **clôturer**, **réattribuer**. Le même verbe du bouton jusqu'au message de confirmation.
- Les messages de confirmation et d'erreur s'affichent en bas de l'écran, fixes, 4 secondes, sans décaler la page.
- Un bouton inactif explique pourquoi, juste dessous.

## 3. Navigation

| | Téléphone | Ordinateur (≥ 1024 px) |
|---|---|---|
| Menu | 4 onglets en bas : Missions, Agenda, Équipe, Bilan | Barre latérale encre : Organigramme, Missions, Agenda, Bilan, Réglages |
| Changer d'asso | Mon compte | Bouton en haut de la barre latérale |
| Compte, notifications | Avatar du bandeau → Mon compte ; cloche dans le bandeau | Bas de la barre latérale |

Droits d'affichage : Bilan pour le bureau ; Réglages pour le président ; Équipe et Organigramme pour le bureau et les respos (un membre voit son pôle en lecture). L'écran d'arrivée est Missions pour un membre, Organigramme pour le bureau sur ordinateur.

Routes : `/org/[id]/missions`, `/org/[id]/mission/[mid]`, `/org/[id]/agenda`, `/org/[id]/equipe`, `/org/[id]/bilan`, `/org/[id]/reglages`, `/compte`, `/notifications`, `/admin`.

## 4. Écrans

Chaque écran prévoit ses états : chargement, vide (avec une phrase qui dit quoi faire), erreur.

### 4.1 Mes missions (téléphone et ordinateur) — maquette `Missions`

- Bandeau : « N missions en cours » et une phrase d'état.
- Mission en retard ou à revoir en premier, en carte large : titre, étiquette, phrase de contexte, bouton principal « Rendre la mission ».
- Autres missions : carte avec le nombre de jours restants à gauche, le titre, le trajet, « Confiée [jour] » et l'échéance.
- Pied : « N missions validées cette semaine ».
- Pour un respo ou le bureau : sélecteur « Les miennes / À valider / Toutes » ; « À valider » liste les rendus en attente.

### 4.2 Fiche mission — maquettes `MissionMembre`, `MissionRespo`

Vue de la personne assignée :

- Si une correction est demandée : le commentaire du respo en haut, avant tout le reste. Pas de bouton « Je commence » dans cet état.
- Trajet, description, lien « Fait partie de la mission … » (lecture seule de la mission parente : conservé).
- Bloc de rendu : lien, fichier (20 Mo max), mot facultatif, bouton « Rendre » ou « Rendre à nouveau ».

Vue du respo ou du bureau :

- En-tête : titre, statut, phrase « Confiée à … par … le … À rendre le … ». Boutons « Modifier » et « Réattribuer ».
- « Modifier » ouvre un panneau : titre, contexte, livrable attendu, lien de dépôt, échéance, priorité. Un changement d'échéance prévient les personnes assignées.
- Sous-missions : titre, personne, statut, action (« Voir le rendu », « Réattribuer »). Boutons « Ajouter une sous-mission » et « Proposer un découpage ».
- Rendu à valider : fichier ou lien, mot de la personne, champ commentaire, « Valider le rendu », « Demander une correction » (inactif sans commentaire, avec l'explication dessous).
- « Clôturer la mission » : inactif tant que toutes les sous-missions ne sont pas validées ; demande une confirmation ; le bureau reçoit « Réalisée par … — vérifiée par … ».
- Statut affiché de la mission parente : « À faire », « En cours » (dès qu'une sous-mission démarre, géré en base), « Prête à clôturer » (toutes validées, calculé), « Validée ».
- Historique en bas.
- Suppression : réservée au bureau, avec confirmation.

« Proposer un découpage » : route serveur `POST /api/ai/split` (API Claude, modèle dans `AI_MODEL`, clé `ANTHROPIC_API_KEY`). Entrée : titre, contexte, livrable, échéance, nombre de membres. Sortie : 3 à 7 sous-missions modifiables. Rien n'est créé sans confirmation. 20 appels par asso et par jour. Activable par asso (`organizations.ai_enabled`).

### 4.3 Agenda, « Ma semaine » — maquette `Main`

- Sélecteur « Ma semaine / Équipe » (« Équipe » visible pour le bureau et les respos, renvoie au 4.4).
- Carte du haut : les sept jours, aujourd'hui surligné, puis un trajet par mission aligné sur les jours, avec son nom et « encore N jours » écrits au-dessus du trait. Un trajet qui dépasse la semaine continue jusqu'au bord.
- Carte du bas : la semaine de 8 h à 20 h. Gris : cours et rendez-vous (calendrier personnel). Couleur de la mission : créneaux réservés. Encre : événements de l'asso.
- Sous la grille : la liste lisible du jour sélectionné (aujourd'hui par défaut ; toucher un jour le sélectionne).
- Toucher un créneau libre propose « Réserver ce créneau pour… » et la liste de ses missions (`work_blocks`).
- Sans calendrier relié : la carte du bas invite à le relier (« Relie ton calendrier pour voir tes cours ici »).
- Données : `my_week(from, to)` et les missions assignées (`mission_assignees.created_at` = jour où elle a été confiée).

### 4.4 Agenda de l'équipe — maquette `AgendaEquipe`

But : superposer les emplois du temps pour trouver un créneau commun, ou partir d'un créneau et voir qui est disponible.

- Colonne « Avec qui ? » : le bureau, chaque pôle, ou « Choisir personne par personne ». Rappel du nombre de calendriers reliés.
- Grille semaine × heures : chaque case affiche le nombre de personnes disponibles, sur quatre paliers de bleu (plus foncé = plus de monde). Le nombre est toujours écrit.
- Clic sur une case, ou glisser sur plusieurs : panneau « Créneau sélectionné » avec le nombre de disponibles, la liste des occupés et des non renseignés, le nom de l'événement, le bouton « Créer l'événement ».
- « Meilleurs créneaux de la semaine » : les trois créneaux de 2 heures avec le plus de disponibles, entre 8 h et 20 h.
- Création : `create_event(...)`. Chaque invité est notifié et répond « Je viens » ou « Je ne viens pas » depuis la notification ou son agenda.
- Sur téléphone : même écran en une colonne, la grille défile horizontalement ; le panneau s'ouvre en feuille depuis le bas.
- Données : `team_availability(org, users[], from, to, 60)` et `slot_people(org, users[], start, end)`.
- Accès : bureau pour toute l'asso ; respo pour les membres de son pôle. Refus en base sinon.

Confidentialité : le bureau et les respos ne reçoivent que « disponible », « occupé » ou « non renseigné ». Le titre des cours et rendez-vous n'est lisible que par la personne. Une personne sans calendrier relié est « non renseignée ».

### 4.5 Équipe (téléphone) et Organigramme (ordinateur) — maquettes `Equipe`, `Organigramme`

- Le bureau, puis un bloc par pôle, repliable, avec son trait de couleur.
- Par personne : avatar, nom, rôle, état écrit (« 2 missions en cours », « 1 mission en retard », « Disponible »), bouton « Confier ».
- « N personnes sans mission depuis un mois » avec leurs noms.
- Ordinateur : colonne « À confier » dans la barre latérale ; glisser une carte sur un pôle (elle arrive chez ses respos) ou sur une personne. Le pôle ouvert montre une colonne par personne avec ses missions et leur trajet.
- Téléphone : « Confier » ouvre une feuille : choisir une mission à confier ou en créer une.
- Sur une mission déjà confiée, l'action s'appelle « Réattribuer ».
- Un respo ne peut déposer que sur les membres de son pôle (déjà garanti en base).

### 4.6 Nouvelle mission

Panneau (feuille sur téléphone) : titre, contexte, livrable attendu, lien de dépôt, échéance, priorité, « Confier à » (facultatif ; libellé « Plus tard »).

### 4.7 Bilan

- Quatre chiffres : en cours, en retard, à valider, terminées sur 30 jours. Préciser sous « Terminées » : « sous-missions et missions directes validées ».
- Charge par personne, par pôle, personnes sans mission depuis un mois.
- Un respo qui valide ou clôture compte comme actif : ne pas le lister « sans mission ».
- « Qui a fait quoi » : phrases correctes (« Samy a confié Logo du gala au pôle Créa »).

### 4.8 Réglages de l'asso (président)

- Nom, couleur, pôles (créer, renommer, couleur, supprimer avec confirmation), membres et rôles, invitations.
- Les pastilles de couleur ont un nom lisible (« Bleu », « Orange »…).
- Les confirmations s'affichent en bas de l'écran.

### 4.9 Mon compte — maquette `Compte`

- Mes associations (changer d'asso).
- Mon calendrier : relier un lien iCal (coller l'adresse, tester, enregistrer), date de dernière mise à jour, erreur éventuelle ; « Échéances dans mon calendrier » (afficher le lien d'abonnement à copier) ; rappel de confidentialité.
- Notifications : nouvelles missions, rappels d'échéance, événements (`notification_prefs`), et activation du push.
- Se déconnecter.

### 4.10 Connexion et administration

- Connexion : l'exemple d'adresse devient « ton.adresse@exemple.fr » et le séparateur « ou avec ton adresse e-mail ».
- Administration : afficher l'adresse e-mail à côté de chaque nom (homonymes).

## 5. Base de données V2 — `0005_v2.sql`

Déjà écrit et testé localement (respo ajouté après coup, statut du parent, disponibilités, confidentialité, événements, créneaux).

Correctifs :

- Un respo qui rejoint un pôle est rattaché aux missions en cours du pôle et notifié. Rattrapage inclus pour l'existant.
- La mission parente passe « en cours » dès qu'une sous-mission démarre.
- `missions.color` attribuée à la création.
- Le push respecte `notification_prefs`.

Nouvelles tables : `calendar_feeds`, `busy_slots`, `work_blocks`, `calendar_tokens`, `notification_prefs`, `events`, `event_attendees`.

Fonctions appelables depuis l'appli :

| Fonction | Rôle |
|---|---|
| `my_week(from, to)` | Cours, créneaux réservés et événements de la personne connectée |
| `team_availability(org, users[], from, to, minutes)` | Par créneau : disponibles, occupés, non renseignés |
| `slot_people(org, users[], start, end)` | Par personne : `disponible`, `occupe`, `inconnu` |
| `create_event(org, titre, start, end, users[], lieu)` | Crée l'événement et prévient les invités |
| `can_view_availability(org, users[])` | Vrai pour le bureau, ou pour un respo sur son pôle |

`busy_slots` n'est écrit que par le serveur (clé de service). Les utilisateurs ne lisent que leurs propres lignes.

## 6. Calendriers : partie serveur à écrire

### Import (lien iCal → `busy_slots`)

- Route `POST /api/calendar/sync`, protégée par l'en-tête `x-hermes-secret` (même secret que le push). Appelée toutes les 2 heures par la base, et juste après l'enregistrement d'un lien (pour ce lien seulement).
- Pour chaque `calendar_feeds` : télécharger, analyser (`node-ical`), développer les répétitions sur la fenêtre de −7 à +60 jours, ignorer les événements « journée entière » et ceux marqués libres, puis remplacer les `busy_slots` du lien en une transaction. Mettre à jour `last_synced_at` ou `last_error`.
- Sécurité du téléchargement : accepter `https://` (convertir `webcal://`), refuser les adresses locales ou privées, délai de 8 secondes, taille maximale 2 Mo, 5 liens par personne.
- Les heures sont stockées en UTC ; l'affichage est en `Europe/Paris`.

### Export (missions → calendrier de la personne)

- Route `GET /api/calendar/[token].ics` : cherche `calendar_tokens.token`, renvoie un calendrier avec une entrée par échéance de mission en cours et par événement accepté.
- Le lien s'affiche dans Mon compte avec un bouton « Copier » et la marche à suivre pour Apple et Google. Prévenir que la mise à jour côté calendrier peut prendre plusieurs heures.

## 7. Phases

Chaque phase se termine par : `tsc` sans erreur, déploiement de prévisualisation, scénario de test passé, relecture visuelle des écrans touchés sur téléphone (390 px) et ordinateur (1440 px) par rapport à la maquette.

**Phase 1 — Socle visuel.** Police Archivo, couleurs en variables CSS, composants de base (`Card`, `Button`, `Chip`, `Band`, `Sidebar`, `Tabs`, `Sheet`, `Toast`, `Route`), nouvelle navigation, retrait du thème sombre automatique, retrait de `ignoreBuildErrors`.
*Validé si :* toutes les pages existantes s'affichent dans le nouveau cadre sans régression fonctionnelle.

**Phase 2 — Missions.** Mes missions, fiche mission (les deux vues), modification, réattribution, confirmations, messages en bas d'écran, nouvelle mission.
*Validé si :* le parcours complet (confier, découper, rendre, demander une correction, rendre à nouveau, valider, clôturer) passe avec trois comptes, et chaque point du rapport de test lié aux missions est corrigé.

**Phase 3 — Équipe et organigramme.** Écran Équipe, organigramme, glisser-déposer avec dnd-kit, animations, feuille « Confier » sur téléphone.
*Validé si :* glisser sur un pôle et sur une personne fonctionne à la souris et au doigt ; un respo ne peut pas déposer hors de son pôle.

**Phase 4 — Mon calendrier.** Mon compte, import iCal, Ma semaine avec cours, créneaux réservés, export `.ics`, préférences de notification.
*Validé si :* un vrai lien iCal de l'école s'importe, les cours apparaissent au bon horaire, le lien d'abonnement s'ajoute dans Apple Calendar.

**Phase 5 — Agenda de l'équipe.** Grille de disponibilités, panneau de créneau, meilleurs créneaux, création d'événement, réponse des invités.
*Validé si :* les nombres de la grille correspondent à un jeu de calendriers connu ; un membre ne peut pas appeler les fonctions de disponibilité ; aucun titre de cours d'un autre n'apparaît nulle part.

**Phase 6 — Bilan, réglages, administration, connexion.** Corrections du rapport, textes, accessibilité.
*Validé si :* les chiffres du bilan sont cohérents avec un jeu de test ; contrastes et zones tactiles vérifiés.

**Phase 7 — Découpage par IA.** Route, quota, interface de correction.
*Validé si :* rien n'est créé sans confirmation ; le quota bloque le 21e appel.

Ordre de priorité si le temps manque : 1, 2, 3 d'abord (tout ce qui existe, en mieux), puis 4 et 5 (la nouveauté), puis 6 et 7.

## 8. Boucle de vérification de l'interface

Après chaque phase :

1. Le modèle relit ses écrans avec les skills de critique de design et d'audit d'accessibilité, et corrige.
2. Un test par Claude dans Chrome sur l'adresse de prévisualisation, avec le scénario de la phase et trois comptes (bureau, respo, membre). Rapport : OK ou problème par étape.
3. Corrections, puis nouveau test, jusqu'à zéro problème bloquant.
4. Samy valide sur son téléphone avant la fusion.

## 9. Rapport de test du 4 décembre : où chaque point est traité

| Point du rapport | Traitement |
|---|---|
| Message de confirmation invisible, page qui se décale | Messages fixes en bas d'écran (phases 1 et 2) |
| Mission non modifiable | « Modifier » (phase 2) |
| E-mail « Confirm your email address » en anglais | Action manuelle, section 10 |
| Respo non notifié, non affiché | Migration 0005 |
| Statut de la mission parente figé | Migration 0005 + « Prête à clôturer » (phase 2) |
| Commentaire du respo sous le formulaire, « Je commence » réaffiché | Fiche mission (phase 2) |
| Bouton inactif sans explication | Texte sous le bouton (phase 2) |
| Clôture et suppression de pôle sans confirmation | Phases 2 et 6 |
| Bilan : « Terminées », respo « sans mission » | Phase 6 |
| « Attribuer » sur une mission déjà attribuée ; « Personne assignée » sur une mission de pôle | « Réattribuer » ; afficher « Pôle Créa » (phases 2 et 3) |
| Texte d'aide de la connexion | Phase 6 |
| « Plus tard (glisser-déposer) » | « Plus tard » (phase 2) |
| Pastilles de couleur sans nom | Phase 6 |
| Tournure « a envoyé une mission au pôle … » | Phase 6 |
| Homonymes dans l'administration | Phase 6 |

## 10. Ce que Samy fait lui-même

1. Supabase → SQL Editor : exécuter `supabase/migrations/0005_v2.sql`.
2. Toujours dans le SQL Editor, après la phase 4 :
   ```sql
   insert into app_config (key, value) values
     ('calendar_sync_url', 'https://hermes-q4eh.vercel.app/api/calendar/sync')
   on conflict (key) do update set value = excluded.value;
   ```
3. Supabase → Authentication → Emails → modèle **Confirm signup** : même sujet et même contenu que le modèle Magic Link (le code seul, en français).
4. Trouver le lien iCal de son emploi du temps de l'école (export « iCal » de l'outil d'emploi du temps) pour tester la phase 4.
5. Phase 7 seulement : créer une clé API Anthropic et l'ajouter dans Vercel (`ANTHROPIC_API_KEY`, `AI_MODEL`).

## 11. Hors périmètre V2

Messagerie interne, connexion directe aux comptes Google ou Microsoft (le lien iCal suffit), appli native, fusion de comptes, détail des calendriers visible par le bureau.
