# Décisions prises pendant le développement

- **Super admin** : défini dans la table `app_settings` (une ligne) plutôt que par variable d'environnement Vercel, car c'est la base qui crée le profil à la première connexion. Voir README, étape 3.
- **Icône** : une seule icône SVG en V1. Des PNG 192/512 seront ajoutés en phase 6 (certains Android les exigent pour l'installation).
- **Garde-fous** : les droits sur les missions sont vérifiés par des triggers SQL en plus des règles RLS (un membre ne peut que passer sa mission en cours ou la rendre ; un respo n'assigne que des membres de son pôle).
- **Build non testé localement** : le code a été écrit sans accès réseau pour installer les paquets ; la première compilation a lieu sur Vercel.
