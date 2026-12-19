# Calendrier des courses 2027 – La Réunion

Site statique (une page) avec mise à jour automatique, chaque nuit, des inscriptions :
statut (ouvertes, à venir, complet), dates de clôture, tarifs, places restantes et relais.

## Contenu

| Dossier / fichier | Rôle |
|---|---|
| `site/index.html` | La page du calendrier (toutes les courses, la carte, le jeu…) |
| `site/topo/` | Fonds de carte et relief |
| `site/data/live.js` | Données du jour, **régénérées automatiquement** (ne pas modifier à la main) |
| `scripts/update.mjs` | Le script qui relève les données sur les sites d'inscription |
| `scripts/parsers.mjs` | Lecture des pages de chaque site |
| `.github/workflows/update.yml` | Lance le script chaque nuit puis republie le site |

Sources lues : SportPro, Chronométrage.com, Alékour, UTOI Inscriptions, Top Chrono, Chrono Run 974,
et le site du Trail des Anglais (statut « complet »).

## Mise en ligne (une seule fois, environ 15 minutes)

1. **Créer un compte** sur https://github.com (gratuit).
2. **Créer un dépôt** : bouton « New repository », nom par exemple `courses-974`, cocher **Public**, puis « Create repository ».
3. **Déposer les fichiers** : sur la page du dépôt, « uploading an existing file », puis glisser le contenu du dossier dézippé
   (`site`, `scripts`, `relais`, `README.md`). Valider avec « Commit changes ».
4. **Ajouter la tâche automatique** : le dossier `.github` est souvent masqué et refusé au glisser-déposer. Le plus sûr :
   « Add file » → « Create new file », taper comme nom `.github/workflows/update.yml`,
   coller le contenu du fichier `update.yml` fourni, puis « Commit changes ».
5. **Activer la publication** : « Settings » → « Pages » → dans « Source », choisir **GitHub Actions**.
6. **Lancer une première fois** : onglet « Actions » → « Mise à jour quotidienne et publication » → « Run workflow ».
   Au bout de 2 à 3 minutes, le site est en ligne à l'adresse `https://VOTRE-NOM.github.io/courses-974/`
   (affichée dans « Settings » → « Pages »).

Ensuite, tout est automatique : chaque nuit à 6 h 17 (heure de La Réunion), les données sont relevées et le site republié.

## Nom de domaine forrestrun.re

1. **Acheter le domaine** `forrestrun.re` chez un bureau d'enregistrement (OVHcloud, Gandi…). Le .re est ouvert aux particuliers résidant dans l'Union européenne.
2. **Dans GitHub d'abord** : « Settings » → « Pages » → « Custom domain », saisir `forrestrun.re`, puis « Save ».
   Puis créer dans le dépôt le fichier `site/CNAME` contenant seulement `forrestrun.re` (« Add file » → « Create new file ») : il est nécessaire avec la publication par GitHub Actions. Ne pas le créer avant d'avoir acheté le domaine.
3. **Chez le bureau d'enregistrement**, zone DNS du domaine :
   - 4 enregistrements **A** pour `forrestrun.re` (champ vide ou `@`) : `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - (facultatif) 4 enregistrements **AAAA** : `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153`
   - 1 enregistrement **CNAME** pour `www` : `VOTRE-NOM.github.io.`
   - Supprimer les éventuels enregistrements A/CNAME créés par défaut (page de parking).
4. **Attendre** (de quelques minutes à 24 h), puis revenir dans « Settings » → « Pages » et cocher **Enforce HTTPS** dès que c'est proposé.

## Si quelque chose ne va pas

- L'onglet « Actions » montre chaque passage. Une croix rouge signale un échec. Le journal indique quel site n'a pas répondu.
- Si un site d'inscription change sa présentation, seule sa partie cesse de se mettre à jour : le reste continue.
  Si presque rien n'a pu être lu, le script garde les données de la veille.
- Les courses vues sur une plateforme mais absentes du calendrier sont listées dans `site/data/live.js`, rubrique `unmatched` :
  c'est le signe qu'une nouvelle course est à ajouter.

## Modifier les courses

La liste des courses, les distances, les notes et les éditions sont dans `site/index.html`.
Pour une modification, il suffit de remplacer ce fichier dans le dépôt (le site est republié automatiquement).
Ne pas retirer la ligne `<script src="data/live.js"></script>` dans l'en-tête.

Vérifier les correspondances entre plateformes et courses : `scripts/update.mjs`, objet `MAP`.

## Tester sur un ordinateur

Avec Node.js 18 ou plus : `node scripts/update.mjs`, puis ouvrir `site/index.html` dans un navigateur.


## Recherche de résultats et cotes (facultatif)
L'espace coureur peut retrouver vos résultats SportPro (nom, prénom, année de naissance) et lire votre UTMB Index.
Il faut pour cela un petit relais gratuit Cloudflare : suivez `relais/README.md`, puis indiquez son adresse dans `site/data/config.js`.
