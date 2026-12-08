# Décisions prises pendant le développement

- **Super admin** : défini dans la table `app_settings` (une ligne) plutôt que par variable d'environnement Vercel, car c'est la base qui crée le profil à la première connexion. Voir README, étape 3.
- **Icône** : une seule icône SVG en V1. Des PNG 192/512 seront ajoutés en phase 6 (certains Android les exigent pour l'installation).
- **Garde-fous** : les droits sur les missions sont vérifiés par des triggers SQL en plus des règles RLS (un membre ne peut que passer sa mission en cours ou la rendre ; un respo n'assigne que des membres de son pôle).
- **Build non testé localement** : le code a été écrit sans accès réseau pour installer les paquets ; la première compilation a lieu sur Vercel.
- **Typage non bloquant** (`ignoreBuildErrors`) : le code a été écrit sans pouvoir installer les paquets ; à retirer après une première vérification `npx tsc --noEmit` en local.
- **Logique métier en fonctions SQL** (`assign_mission`, `submit_mission`, `review_mission`, `close_mission`, `invite_member`, `create_org`) : droits et notifications gérés au même endroit, côté base.
- **Règle de lecture des missions** basée sur les champs de la ligne (et non une recherche par id), sinon une mission tout juste créée n'apparaît pas dans la réponse.
- **Push** : la base appelle `/api/push` (extension pg_net) à chaque notification créée ; l'adresse et le secret sont dans la table `app_config` (inaccessible aux utilisateurs). Les abonnements expirés sont supprimés automatiquement.
- **Relances** : fonction SQL `send_reminders()` lancée toutes les heures par pg_cron, envoi entre 9 h et 20 h (Paris), doublons évités par `reminders_sent`. Ce passage horaire garde aussi le projet Supabase gratuit actif.
- **Fichiers rendus** : bucket privé `livrables`, chemin `<mission_id>/<fichier>`, 20 Mo max ; seules les personnes assignées déposent, ceux qui voient la mission lisent (liens signés d'1 h).

## V2

- **Glisser-déposer avec dnd-kit** (remplace le HTML5 natif de la V1) : fonctionne à la souris, au doigt (appui de 180 ms) et au clavier. Sur téléphone, le bouton « Confier » reste la voie principale.
- **Animations avec motion**, désactivées si le système demande moins d'animations (`MotionConfig reducedMotion="user"`).
- **Lecteur iCal maison** (`lib/ical.ts`) plutôt que node-ical : pas de dépendance, testé hors ligne (fuseaux, heure d'été, récurrences hebdomadaires, exceptions, occurrences déplacées). Récurrences gérées : DAILY, WEEKLY (BYDAY), MONTHLY (jour du mois) ; les autres ne donnent que la première occurrence.
- **Lecture des calendriers protégée** (`lib/safe-fetch.ts`) : https seulement, adresses privées refusées même après redirection, 8 s et 2 Mo au maximum, 5 calendriers par personne.
- **Confidentialité des agendas** : les cours (avec titre) ne sont lisibles que par leur propriétaire ; le bureau et les respos passent par `team_availability` et `slot_people`, qui ne renvoient que disponible, occupé ou non renseigné. Un respo ne voit que les membres de ses pôles.
- **Synchronisation toutes les 2 heures** par pg_cron (`request_calendar_sync`), en plus du bouton « Mettre à jour maintenant ». Fenêtre importée : 7 jours en arrière, 60 jours en avant.
- **Export iCal par lien secret** (`/api/calendar/feed/<jeton>.ics`) : le jeton de 64 caractères fait office de mot de passe ; « Créer un nouveau lien » invalide l'ancien.
- **Découpage par IA** : désactivé par défaut, 20 propositions par asso et par jour (`consume_ai_quota`), rien n'est créé sans confirmation. Le texte de la mission est envoyé comme donnée, avec consigne de ne suivre aucune instruction qu'il contiendrait.
- **Réattribution** par `reassign_mission` : refusée pour une mission rendue ou validée ; seule une personne du bureau peut réattribuer une mission principale.
- **Écran d'arrivée** : l'organigramme pour le bureau et les respos sur ordinateur, « Mes missions » sinon. Avec une seule asso, l'accueil y mène directement (le lien « Changer d'asso » garde l'accès à la liste).
- **Orange de la marque** (#FF6B3D, celui de l'aile du logo) : utilisé seulement comme accent (onglet et menu actifs, pastilles de nouveautés et de compteurs, jour d'aujourd'hui, notifications non lues, sélection de texte). Jamais pour un statut, pour ne pas le confondre avec le rouge des retards. Texte posé dessus en bleu marine (contraste suffisant), texte orange sur blanc en #B33A12.
- **Comptes en attente** : pas de nouvel écran d'inscription, la connexion crée déjà le compte. La personne sans asso voit un formulaire « Rejoindre une asso » (`request_join`), les super admins sont prévenus et l'ajoutent depuis l'administration (`admin_people`, `invite_member`). La demande disparaît dès que la personne entre dans une asso.
- **Invitations par e-mail** : envoyées par Supabase (`inviteUserByEmail`, SMTP déjà configuré), pas par un service en plus. Le lien de l'e-mail passe par `/auth/confirm` (jeton vérifié côté serveur). Si la personne a déjà un compte de connexion, elle reçoit un code de connexion à la place.

## V2.2 : interface alignée sur le logo

- **Formes** : coins arrondis plus généreux (14 px pour les cartes, boutons et champs ; étiquettes et onglets segmentés en pilule ; feuilles à 28 px), bandeaux bleu nuit arrondis en bas sur téléphone.
- **Bouton principal corail** avec l'ombre décalée du H du logo, qui s'enfonce au clic. Boutons secondaires blancs, bordure et ombre bleu nuit. Liens soulignés en corail (en rouge pour les actions de suppression).
- **Titres en Fredoka** (rond et épais comme la lettre du logo), texte courant toujours en Archivo.
- **Accent d'interaction** (focus, survol, zones de dépôt) passé du bleu au corail profond #E5532B ; le bleu ne reste que pour l'étiquette « En cours » et la palette des missions.
- **Aile du logo** (`public/wing.png`, découpée du logo) dans les écrans vides, le chargement et la carte « Mission validée ».
- **Onglet actif** sur téléphone : pastille corail clair derrière l'icône. Messages de confirmation en pilule bleu nuit avec une coche corail.
- Trajet des missions plus épais, échéance marquée par un anneau (vert plein une fois validée). Carte glissée dans l'organigramme légèrement penchée, comme le H.
- Corrigés au passage : nom des pôles invisible dans l'organigramme quand il y en a beaucoup, noms tronqués dans le bilan, « encore -2 jours » sur une mission validée, interrupteurs sans libellé visible.
- **Alternance** (0008) : jours en entreprise stockés comme un petit rythme hebdomadaire (jour, début, fin, heure de Paris) dans `work_study`, et non comme des événements recopiés : rien à mettre à jour d'une semaine à l'autre. Ils comptent comme « occupé » sans détail pour le bureau, et une personne qui les a renseignés n'est plus « non renseignée ». Pas de rythme par semaines alternées pour l'instant (à ajouter si besoin : date de début et de fin, ou semaines paires et impaires).

## V2.4

- **Canal d'annonces** (0009) : un seul canal par asso, en lecture pour tous les membres, en écriture pour le bureau. Pas de messagerie libre (pas demandée, et lourde à modérer). Sondages à choix unique, vote modifiable tant que le sondage est ouvert, résultats visibles après avoir voté. Tout le fil passe par `channel_feed` (une seule requête, droits vérifiés côté base).
- **Événement annoncé** : `create_event(..., p_announce)` crée l'annonce et prévient tous les membres ; `respond_event` permet à un membre non invité de s'inscrire uniquement si l'événement a été annoncé.
- **Occupé l'emporte sur non renseigné** : une personne sans calendrier qui a noté une soirée apparaît occupée ce soir-là. Seules les réponses « oui » aux événements rendent occupé (plus les invitations en attente).
- **Indisponibilités perso** : table `personal_events`, ponctuelles ou hebdomadaires (avec date de fin facultative), lisibles uniquement par leur propriétaire.
- **Vacances scolaires** : une liste unique pour l'école (`school_holidays`), saisie par le super admin. L'alternant coche « en entreprise pendant les vacances » et peut ajouter ses propres périodes ; ces semaines-là (lundi à vendredi) remplacent ses jours habituels.
- **Script de vérification** `supabase/VERIFIER-LA-BASE.sql` : lecture seule, fonctionne quel que soit l'état de la base. La 0009 peut être relancée sans risque.

## V2.5

- **Missions perso** (0010) : colonne `is_personal`. Un membre crée une mission principale seulement si elle est personnelle (`create_personal_mission`, garde-fou adapté) ; il en est l'unique assigné et la gère (modifier, terminer, supprimer). Pas de validation par un tiers : `complete_personal_mission` la passe en validée par son auteur, avec un lien facultatif. Visibles par l'auteur, le bureau et le respo du pôle choisi.
- **Semaines en entreprise repérées** : une semaine (lundi à vendredi) compte comme entière en entreprise si l'alternant a coché l'option et qu'elle est vide de cours dans son emploi du temps, à condition que la dernière lecture couvre la semaine et que l'emploi du temps continue après (sinon ce sont des cours pas encore publiés). Les périodes nommées « vacances », « férié », « congés »… sont aussi lues (`feed_holidays`). La liste du super admin devient facultative.
- **Arborescence et suivi** : vue dépliable mission de pôle puis sous-missions pour les respos et le bureau ; frise « Suivi de la répartition » sur la fiche d'une mission de pôle.

## V2.6
- Agenda : plage horaire au choix (7h–22h30 par défaut, 8h–20h, 7h–minuit, toute la journée), mémorisée sur l'appareil.
- Sondages : le bureau voit toujours les résultats et, pour chaque option, qui a voté (RPC `poll_voters`, refusée hors bureau). Les membres ne voient que les pourcentages, après avoir voté.
- Organigramme respo : uniquement son ou ses pôles, sans la carte du bureau ; chiffres du pôle (en cours, à valider, en retard), missions du pôle avec leur avancement dans le tiroir, glisser-déposer des sous-missions entre les personnes du pôle.
- Organigramme bureau : bascule « Par pôle » / « Tout voir : qui fait quoi » qui affiche tous les pôles et le travail de chacun d'un coup ; chaque personne affiche ses missions terminées ce mois.
- Téléphone : sous chaque nom, les missions en cours avec leur échéance.

## V3
- Inscription discrète : un nouveau compte ne voit plus aucune asso. Il écrit un message (asso, pôle, promo) ; le super admin l'ajoute à l'asso existante ou crée l'asso (raccourci « Son asso n'existe pas ? Créer l'asso »). L'asso est pré-sélectionnée quand son nom apparaît dans le message. `list_orgs_public` ne renvoie plus rien ; `request_join` exige un message et ignore l'asso.
- Nom officiel : le super admin corrige le prénom et le nom d'un compte (« Corriger le nom ») et peut empêcher la personne de le modifier (`profiles.name_locked`, protégé par un trigger, y compris contre une modification directe de la table).
- Mode incognito (Mon compte) : sur le téléphone, la notification dit seulement « Nouvelle mission », « Rappel », « Nouvelle annonce » ou « Du nouveau », précédée d'une pastille emoji de la couleur de l'asso (`color_dot`). Ni titre, ni nom d'asso, et le lien ouvert est /notifications. Le masquage est fait dans la base, avant l'envoi.
- Insistance des notifications par asso (`organizations.notif_level`), réglée par la présidence (Réglages) ou le super admin (fiche de l'asso) : discret (push seulement pour une mission reçue ou un rendu à valider, aucun rappel), normal (comme avant), insistant (rappels J-5, J-2, veille, jour J, puis chaque jour de retard ; bureau prévenu 3 jours de suite). Toutes les notifications restent dans la cloche.
- Sécurité : plus aucune fonction de la base n'est exécutable sans être connecté (droit retiré à PUBLIC et anon, gardé pour authenticated et service_role).
- Vérification avant V3 : chaque appel de l'appli correspond à une fonction ou une table existante ; tous les scénarios de test (missions, respos, missions perso, alternance, agenda, canal, sondages, comptes) repassés sur une base neuve.

## V3.1
- Le nom affiché n'est plus modifiable par la personne après l'inscription. Seuls la présidence d'une de ses assos (Réglages > Membres > « Changer le nom ») et le super admin (Admin > Comptes) peuvent le changer, via `set_member_name`. Bloqué aussi au niveau de la table (trigger `guard_profile_name`). La personne est notifiée.

## V3.2
- Ressources d'une mission (`mission_resources` + espace privé `ressources`, 10 Mo par fichier, 15 ressources par mission) : liens (nom reconnu : Dossier Google Drive, Google Sheets, Canva…), images (réduites en WebP 1600 px dans le navigateur avant l'envoi) et documents (PDF, Excel, Word, diapos, texte). Ajout à la création de la mission ou ensuite sur sa page (coller, glisser-déposer, appareil photo). Visibles par ceux qui voient la mission ; une sous-mission montre aussi les ressources de sa mission principale. Ajout : qui gère la mission ou y est assigné ; suppression : qui gère, ou l'auteur. Les fichiers sont effacés quand la mission est supprimée.
- Bouton « + Réunion » en haut de l'agenda pour le bureau et les respos : nom, jour, heure, durée, lieu, invités (groupes rapides par pôle, bureau, toute l'asso, ou cases à cocher, avec disponibilités), et option « Diffuser dans le canal d'annonces ». `create_event` est ouvert aux respos (`is_org_respo`).

## V3.3
- Agenda : la barre « Heures » et la navigation de semaine sont placées juste au-dessus de la grille (après les invitations), dans « Ma semaine » comme dans « L'équipe ».
- Réunions : un bloc de réunion (grille, liste du jour, invitation) ouvre son détail (`event_details`) : horaire, lieu, organisateur, Je viens / Je ne viens pas, et pour qui la gère la liste des réponses. Qui l'a créée ou le bureau peut la modifier (`update_event` : titre, horaire, lieu, invités, diffusion dans le canal) ou la supprimer (`delete_event`). Les invités restants sont prévenus d'un changement d'heure ou de lieu, les nouveaux invités reçoivent une invitation, et les invités d'une réunion supprimée sont prévenus de l'annulation.

## V3.4
- Réunion ciblée sur un ou plusieurs pôles (`events.pole_ids`) : choisis dans « Pour quel pôle ? » (un respo ne cible que ses pôles, le bureau tous). Les membres des pôles ciblés sont invités d'office et notifiés (« Réunion de ton pôle »). Avec « Qui peut la voir ? : Toute l'asso », la réunion est aussi dans le canal, sans notification pour les autres : leur carte affiche la pastille du pôle, « Ouverte à tous » et « Je viens aussi ». Pour les membres du pôle : liseré de la couleur du pôle, « Ton pôle », « Ta présence est attendue ». Choix par défaut : un respo cible son pôle, visible par toute l'asso ; le bureau part sans pôle, sur invitation.

## V3.5
- Un respo crée des missions pour son pôle (bouton « Nouvelle mission » dans l'organigramme et la page Missions), sans attendre une mission du bureau. La mission est rattachée au pôle et ne peut être confiée qu'à ses membres (garde-fou patché : `respo_root_ok`). Elle apparaît dans « À confier » et se glisse sur un membre.
- Vue respo de l'organigramme : la liste « sans mission depuis un mois » ne montre que les membres de ses pôles ; textes du tiroir sans répétition ; compteur « 0 en cours » masqué.

## V4 — Tâches collaboratives
- Interrupteur « Tâche collaborative » à la création d'une mission ou d'une mission perso (ou plus tard : « Rendre collaborative »), avec « Qui participe ? ». Participants = assignés (+ créateur). Ajout/retrait : créateur, respo du pôle, bureau ; pour une mission perso, son créateur (garde-fou `collab_perso_ok`).
- Onglet « Discussion » (`chat_feed`, temps réel sur `mission_messages` et `mission_votes`) : messages, réponses, mentions @ (notifiées, même en mode discret), images et fichiers (espace « ressources », 10 Mo), votes rapides (2 à 6 choix, vote modifiable), décisions épinglées en haut (créateur, respo, bureau ; un vote peut devenir une décision).
- Corrections : l'auteur modifie ou supprime pendant 15 minutes ; le bureau peut retirer un message (« Message retiré par le bureau »).
- Lecture : participants et gestionnaires ; le bureau et les respos du pôle lisent sans être notifiés (sauf mention).
- Notifications regroupées : une seule « N nouveaux messages » non lue par personne et par mission ; incognito → « Nouveau message » ; liens vers #discussion. Pastilles de non-lus (`my_unread_chats`) dans les listes, l'arborescence et l'organigramme ; l'onglet Discussion s'ouvre d'office s'il y a du non-lu.
- Mission validée ou annulée : discussion en lecture seule.
- Respo sur téléphone : titre « Ton pôle : … » et bouton « Nouvelle mission » dans l'onglet Équipe.

## V4.1
- Clic sur un créneau libre de « Ma semaine » : une seule fenêtre au titre du créneau, avec les onglets Réunion (bureau et respos, ouvert par défaut), Empêchement (ouvert par défaut pour les membres) et Mission (temps réservé pour une de ses missions). L'onglet Réunion est la fenêtre « + Réunion » en version courte (nom, durée, pôle, visibilité, disponibilité des invités) ; jour, lieu et invités sont sous « Plus d'options ». Empêchement : Colle, Rendez-vous, Soirée, Anniversaire, Sport, Entreprise, ou texte libre ; l'équipe voit seulement « occupé ».
- Agenda de l'équipe : le clic sur un créneau ouvre la même fenêtre de réunion, avec les personnes choisies déjà invitées (l'ancienne fenêtre de créneau, en double, est supprimée).
- Doublons retirés : bouton « Je ne suis pas dispo » au-dessus de la grille (le clic sur une heure suffit) ; sur téléphone, les deux boutons deviennent « + Ajouter à cette journée ».
- Administration : onglet « Vacances » supprimé (les vacances et semaines en entreprise sont repérées dans les emplois du temps). Dans la fiche d'une asso, le bloc de demandes liste désormais les comptes en attente dont le message cite l'asso.
- Retrouver les tâches collaboratives : section « Tes discussions » en haut de « Missions » (celles où tu participes, non lues en premier, ouverture directe sur la discussion) ; pastille du nombre de messages non lus sur l'onglet Missions (téléphone) et dans la barre latérale.

## V4.2 — Onglet Messages
- « Messages » remplace « Annonces » dans la barre du bas et la barre latérale, façon WhatsApp : le canal « Annonces <asso> » épinglé en haut (dernière annonce, nombre de sondages et d'événements à répondre), puis les discussions des tâches collaboratives où je participe, la plus récente d'abord (dernier message, heure, non-lus, @ si mention, « terminée »). Fonctions `my_chats` et `channel_summary`.
- Pastille de l'onglet Messages = messages non lus + réponses attendues dans le canal (temps réel).
- Téléphone : quatre onglets (Missions, Messages, Agenda, Équipe) ; le Bilan devient une icône dans la barre du haut pour le bureau. La section « Tes discussions » de Missions est retirée (doublon de Messages).
- La page Annonces garde un lien « ‹ Messages » pour revenir.
- Pastilles « à faire » sur chaque onglet (téléphone et barre latérale) : Missions = mes missions en retard ou à corriger + rendus que je dois valider ; Messages = non-lus + réponses attendues dans le canal ; Agenda = invitations à des réunions de l'asso sans réponse ; Équipe / Organigramme = missions sans personne que je peux confier (bureau et respos). Mises à jour en temps réel et après chaque réponse.
