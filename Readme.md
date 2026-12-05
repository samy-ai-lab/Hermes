# Hermes

Gestion des missions pour les assos : bureau → respos → membres.
Next.js + Supabase + Vercel. Plan complet : voir le document « plan-appli-gestion-equipe » du Projet Claude.

**État : V2**
- Interface refaite : téléphone avec 4 onglets (Missions, Agenda, Équipe, Bilan), ordinateur avec barre latérale (Organigramme, Missions, Agenda, Bilan, Réglages).
- Missions : confier, rendre (lien ou fichier), valider, demander une correction, clôturer, **réattribuer**, **modifier** (les personnes sont prévenues si l'échéance change), trajet de chaque mission de la date confiée à l'échéance.
- **Organigramme avec glisser-déposer** (ordinateur) : déposer une mission sur un pôle ou une personne, la redéposer ailleurs pour la réattribuer.
- **Agenda** : « Ma semaine » avec les cours importés depuis un lien iCal, les créneaux réservés pour ses missions et les événements ; **agenda de l'équipe** (le bureau et les respos voient qui est disponible, jamais le détail), création d'événements avec invitations.
- **Export iCal** des échéances vers l'agenda du téléphone, **préférences de notification**, page **Mon compte**.
- **Découpage par IA** des missions de pôle (facultatif, à activer dans les réglages de l'asso).
- **Comptes libres** : chacun crée son compte (Google ou code e-mail) et demande l'asso qu'il veut rejoindre ; le super admin voit les comptes en attente dans l'administration et les ajoute.
- **Invitations par e-mail** : le président invite une adresse, la personne reçoit un e-mail (modèle « Invite user » de Supabase, texte dans `supabase/emails/invite-user.html`).
- Toujours là : push sur téléphone, relances automatiques J-2, jour J et retard, bilan « qui a fait quoi ».

**Migrations SQL à exécuter dans l'ordre** (Supabase > SQL Editor) : `0001_schema.sql`, `0002_set_my_name.sql`, `0003_workflow.sql`, `0004_v1.sql`, `0005_v2.sql`, `0006_v2_interface.sql`, `0007_comptes_en_attente.sql`.

**Configuration des push et des calendriers** (une fois, après les migrations) :
```sql
insert into app_config (key, value) values
  ('push_url', 'https://<ton-adresse>.vercel.app/api/push'),
  ('push_secret', '<même valeur que PUSH_WEBHOOK_SECRET dans Vercel>'),
  ('calendar_sync_url', 'https://<ton-adresse>.vercel.app/api/calendar/sync')
on conflict (key) do update set value = excluded.value;
```
Clés VAPID : `npx web-push generate-vapid-keys`, à mettre dans Vercel (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`).
Découpage par IA (facultatif) : `ANTHROPIC_API_KEY` et `AI_MODEL` dans Vercel.

Guide détaillé de la V2 : `GUIDE-V2.md`. Maquettes de référence : `design/maquette/`.

## Mise en route (≈ 20 min)

### 1. GitHub
Crée un dépôt vide `hermes`, puis dans ce dossier :
```bash
git remote add origin https://github.com/<ton-compte>/hermes.git
git push -u origin main
```

### 2. Supabase
1. supabase.com → New project → nom `hermes`, région **Europe (Paris ou Francfort)**.
2. **SQL Editor** → colle tout `supabase/migrations/0001_schema.sql` → Run.
3. Toujours dans SQL Editor, déclare ton adresse super admin :
   ```sql
   insert into app_settings (super_admin_email) values ('ton.adresse@exemple.fr');
   ```
   (À faire **avant** ta première connexion.)
4. **Project Settings → API** : copie `Project URL`, la clé `anon` et la clé `service_role`.

### 3. Vercel
1. vercel.com → Add New Project → importe le dépôt `hermes`.
2. Ajoute les variables d'environnement (voir `.env.example`) : `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy. Note l'adresse obtenue (ex. `hermes-xxx.vercel.app`), mets-la dans `NEXT_PUBLIC_APP_URL`, puis Redeploy.
4. Dans Supabase → **Authentication → URL Configuration** : *Site URL* = ton adresse Vercel, et ajoute `https://<adresse>/auth/callback` aux *Redirect URLs*.

### 4. Connexion Google
1. console.cloud.google.com → nouveau projet → **APIs & Services → OAuth consent screen** (External, nom « Hermes »).
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   *Authorized redirect URI* : `https://<ton-projet>.supabase.co/auth/v1/callback`.
3. Copie Client ID et Client secret dans Supabase → **Authentication → Providers → Google** → Enable.

### 5. Connexion par code e-mail
1. Supabase → **Authentication → Emails → Magic Link** : colle `supabase/templates/code-connexion.html`, sujet « Ton code de connexion Hermes ».
2. Vérifie que la longueur du code (*Email OTP length*, dans Providers → Email) est **6**.
3. **SMTP** (indispensable au-delà de quelques tests : l'envoi intégré de Supabase est très limité) : crée un compte Resend (ou équivalent), vérifie ton domaine (enregistrements DNS), puis Supabase → **Authentication → Emails → SMTP Settings** avec les identifiants fournis. Expéditeur conseillé : `hermes@<ton-domaine>`.

### 6. Vérifier
- Connexion Google ✔︎
- Connexion avec une **vraie adresse ISEP** : le code arrive (regarder les indésirables) ✔︎
- Sur iPhone : Safari → Partager → *Sur l'écran d'accueil*, ouvrir Hermes depuis l'icône, se connecter par code ✔︎
- Ton compte affiche le bandeau « Super admin » ✔︎

## Développement local
```bash
npm install
cp .env.example .env.local   # puis remplis
npm run dev
```
