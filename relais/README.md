# Relais Forrestrun.re (Cloudflare Worker, gratuit)

Le site est statique : un navigateur ne peut pas lire directement les classements SportPro ni un profil UTMB.
Ce petit relais le fait à la demande d'un coureur et ne renvoie que ce qui le concerne. Il ne stocke rien.

## Installation (10 minutes, sans rien installer sur l'ordinateur)
1. Créez un compte gratuit sur https://dash.cloudflare.com/sign-up
2. Menu **Workers & Pages** → **Create** → **Create Worker**. Nommez-le `relais-forrestrun`, puis **Deploy**.
3. Cliquez sur **Edit code**, effacez tout, collez le contenu de `worker.js`, puis **Deploy**.
4. Copiez l'adresse affichée, du type `https://relais-forrestrun.VOTRE-NOM.workers.dev`.
   En l'ouvrant dans le navigateur, vous devez voir `{"ok":true,...}`.
5. Dans le dépôt GitHub, ouvrez `site/data/config.js` et mettez cette adresse :
   `window.RELAIS = 'https://relais-forrestrun.VOTRE-NOM.workers.dev';`
   Enregistrez (Commit). Le site se met à jour tout seul en 1 à 2 minutes.

Avec l'offre gratuite : 100 000 appels par jour, largement assez.

## Ce que fait le relais
- `/sportpro/annee?y=2025` : liste des épreuves adultes de l'année (SportPro).
- `/sportpro/cherche?ids=…&nom=…` : lignes de classement contenant ce nom (6 épreuves par appel). Le prénom et l'année de naissance sont vérifiés dans le navigateur du coureur.
- `/utmb?u=…` : UTMB Index et résultats d'un profil UTMB public.

ITRA et Betrail protègent leur site contre les robots : leurs cotes restent à saisir à la main.
Chronométrage.com n'a pas de recherche publique par coureur : ses résultats se consultent sur son site.
