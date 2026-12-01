# Décisions prises pendant le développement

- **Super admin** : défini dans la table `app_settings` (une ligne) plutôt que par variable d'environnement Vercel, car c'est la base qui crée le profil à la première connexion. Voir README, étape 3.
- **Icône** : une seule icône SVG en V1. Des PNG 192/512 seront ajoutés en phase 6 (certains Android les exigent pour l'installation).
- **Garde-fous** : les droits sur les missions sont vérifiés par des triggers SQL en plus des règles RLS (un membre ne peut que passer sa mission en cours ou la rendre ; un respo n'assigne que des membres de son pôle).
- **Build non testé localement** : le code a été écrit sans accès réseau pour installer les paquets ; la première compilation a lieu sur Vercel.
- **Glisser-déposer natif HTML5** plutôt que dnd-kit (aucune dépendance en plus). Sur téléphone, le bouton « Attribuer » remplace le glisser-déposer.
- **Typage non bloquant** (`ignoreBuildErrors`) : le code a été écrit sans pouvoir installer les paquets ; à retirer après une première vérification `npx tsc --noEmit` en local.
- **Logique métier en fonctions SQL** (`assign_mission`, `submit_mission`, `review_mission`, `close_mission`, `invite_member`, `create_org`) : droits et notifications gérés au même endroit, côté base.
- **Règle de lecture des missions** basée sur les champs de la ligne (et non une recherche par id), sinon une mission tout juste créée n'apparaît pas dans la réponse.
- **Push** : la base appelle `/api/push` (extension pg_net) à chaque notification créée ; l'adresse et le secret sont dans la table `app_config` (inaccessible aux utilisateurs). Les abonnements expirés sont supprimés automatiquement.
- **Relances** : fonction SQL `send_reminders()` lancée toutes les heures par pg_cron, envoi entre 9 h et 20 h (Paris), doublons évités par `reminders_sent`. Ce passage horaire garde aussi le projet Supabase gratuit actif.
- **Fichiers rendus** : bucket privé `livrables`, chemin `<mission_id>/<fichier>`, 20 Mo max ; seules les personnes assignées déposent, ceux qui voient la mission lisent (liens signés d'1 h).
