# TheHeist : ambiances et direction visuelle des trois maps

Direction artistique et paramètres de rendu des trois maps de **TheHeist** (vue 3D derrière le personnage).
Chaque map pose un lieu, une heure et une température franchement distincts : plein air doré pour la **Rue marchande**, intérieur feutré ambre et émeraude pour le **Casino**, souterrain frais et contrasté pour la **Station de métro**. Aucune map ne reprend la nuit violette ni les néons roses de l'ancienne Basse-Ville.

Le rendu s'appuie sur le pipeline existant (`apps/client/src/games/theheist/place.ts`, `stage.ts` et `apps/client/src/games/common/three/postfx.ts`) : aucune lumière ponctuelle dynamique, mais une `HemisphereLight`, une `DirectionalLight` porteuse d'ombres douces, la carte 2D des halos (`pools`) et les faisceaux de torches des vigiles. Les modèles GLB n'embarquent aucune texture (CSP sans `blob:`) : toutes les surfaces utilisent des couleurs par sommet (`COLOR_0`) avec deux matériaux, `mat` et `neon` (réservé aux vraies sources de lumière).


---

## 0. La nuit : régler l'éclairage

Depuis que voir dépend de la lumière, les trois lieux se jouent dans la pénombre. Les sections 1 à 3 restent la référence pour les matières,
les palettes et les repères ; pour la lumière, c'est le bloc `night` de chaque lieu dans `ambiance.ts` qui compte.

| Réglage | Effet |
|---|---|
| `sky`, `ground` | Pénombre : teinte et force de ce qui tombe d'en haut et de ce qui remonte du sol. |
| `fill` | Jour frisant qui distingue les murs selon leur orientation. Sans lui, un angle disparaît. |
| `moon` | Dehors seulement : direction, teinte, force. Arrêtée par les murs. |
| `lamps`, `torch` | Force des lampes et des torches à l'image. |
| `sight` | Ce qu'ajoute la vision de nuit d'un voleur. |
| `haze` | Poussière dans l'air : visibilité des faisceaux. |

Aucune de ces valeurs ne change qui se voit. Cela, ce sont les lampes de `maps.ts` (place, portée `r`, force `power`) et les torches de
`classes.ts` : y toucher change les règles.

**Hors lumière, il fait noir** (`NIGHT`, `lighting.ts`), pour les deux camps : là où un joueur peut être sans être vu, on ne distingue presque rien. Il reste
un peu de pénombre autour de soi : trois mètres pour un vigile, jusqu'où il devine un corps dans le noir ; sept, de moins en moins, pour un voleur, de quoi
marcher. Un îlot s'arrête net au seuil des règles. Repère, mesuré par `lumiere.ts --sols` : un sol éclairé est au moins quarante fois plus clair qu'un sol à l'ombre.
D'où cela vient : [`etudes/ogat-image.md`](etudes/ogat-image.md).

**Avec les nouvelles matières**, la pénombre a une direction. Elle se règle lieu par lieu dans `light/night.ts` (`HUSH`) :

| Réglage | Effet |
|---|---|
| `moon`, `pane` | Clair de lune par la verrière : ses montants et ses éventails se dessinent au sol, les murs et cloisons l'arrêtent. |
| `spots`, `lamp` | Veilleuses basses, sur pile. Courant coupé, elles baissent et rougissent. Une veilleuse sans mur derrière elle, ou devant un passage, ne se pose pas. |
| `sky`, `ground`, `fill` | Le reste de la pénombre, plus sombre dans les alcôves. |
| `wet` | Flaques, à ciel ouvert dans la rue, par plaques au métro ; l'averse mouille tout. L'eau fonce à peine le sol et rend peu les lampes : elle ne doit passer ni pour une ombre, ni pour un endroit éclairé. |
| `grade` | Contraste et teintes de l'image finale. |

Ces lueurs n'éclairent personne pour les règles. `night.test.ts` les tient sous 20 % de la clarté d'une surface juste au seuil où l'on se fait voir. La couronne d'une
torche et son rebond suivent la même idée : le cône des règles reste la seule zone franche.

Pour essayer sans rien écrire :

```sh
pnpm exec tsx scripts/theheist/lumiere.ts --lieu=casino,rue,metro --cran=haute,basse --vue=0,1,2 \
  --etat=lampes,coupe,torches,fusee,nuit --nuit='{"lamps":3,"haze":0.05}' --out=/tmp/lum
```

La planche est dans `/tmp/lum/planche.jpg`. Trois repères à garder : hors lumière, l'image est noire et c'est voulu, un îlot de lumière se distingue d'un coup d'œil, et une surface claire en pleine torche garde son motif.

---

## 1. Rue marchande

Une rue commerçante de centre-ville en plein air, bordée de boutiques à auvents, de trottoirs larges, d'une placette centrale et d'un angle de livraison.

### Moment
**Fin d'après-midi, heure dorée (~17 h 45)** : le soleil est bas, l'air est clair et sec. Un côté de la rue baigne dans la lumière chaude directe, l'autre reste dans une ombre fraîche et lisible où les premières vitrines s'allument.

### Lumière principale et d'appoint
- **Principale (`DirectionalLight`)** : soleil bas oblique (élévation ~26°, azimut sud-ouest), teinte miel chaud `#FFD8A8`, intensité `2.35`. Projetant des ombres nettes et allongées qui ancrent tous les objets sur les pavés.
- **Ambiante (`HemisphereLight`)** : voûte bleu clair `#8EC5E8`, rebond de pierre chaude au sol `#C99A72`, intensité `1.15`.
- **Appoint (carte `pools`)** : halos doux devant les vitrines déjà éclairées et sous les auvents côté ombre (`#FFCF86`, faible rayon), sans jamais rivaliser avec le soleil. Les faisceaux de torches des vigiles restent visibles mais discrets dans les zones d'ombre.
- **Liseré / AO** : contre-jour doré discret (`#FFE2BA`, faible intensité) ; occlusion ambiante teintée bleu-ardoise `#3B4A62` (jamais violet).

### Brouillard
Brume sèche lointaine, chaude et pâle (`#E8D9C4`), `THREE.Fog(0xE8D9C4, 42, 115)`. Les 40 premiers mètres restent parfaitement nets pour repérer objets et vigiles ; seuls les toits et l'arrière-plan se fondent en perspective aérienne.

### Ciel
Dôme dégradé à trois bandes (sans texture, couleurs par sommet ou petit shader) :
- Zénith : bleu ardoise clair `#4E89B8`
- Mi-ciel : bleu poudré `#9CC7DF`
- Horizon : abricot pâle `#F4CFA0` (renforcé côté soleil jusqu'à `#FFE2B8`)

### Matières
- **Sols** : pavés calcaire sec, dalles de trottoir claires, bordures granit, bitume usé (sol sec partout, `wet: false` ; pas de flaques miroirs).
- **Architecture** : pierre sablée, enduits mats (craie, ocre, bleu-gris), menuiseries bois peint, toile de store rayée mate, fonte sombre sur les lampadaires et grilles.
- **Objets** : tôle émaillée (scooter, fourgon, borne d'incendie, frigo), bois peint et ardoise (chevalet), tissu acoustique et plastique mat (enceinte), laiton patiné sur les poignées et vitrines.
- **Émissif (`neon`)** : strictement limité aux phares du scooter et du fourgon, aux spots internes des vitrines à voler et aux ampoules de quelques lampadaires à l'ombre.

### Palette

| Rôle | Teinte | Code |
|---|---|---|
| Pavés rue | Calcaire gris-beige | `#9E9589` |
| Trottoirs | Pierre claire | `#C4B9A8` |
| Chaussée / bordures | Bitume usé / granit | `#575552` / `#7D766D` |
| Façades (3 variantes) | Craie / ocre pâle / bleu-gris | `#E4D8C4` / `#D8B07C` / `#8BA0A8` |
| Soubassements & toits | Ardoise / zinc / tuile | `#4A4E54` / `#5C6773` / `#A85D44` |
| Auvents & accents | Rouge brique / vert sauge / moutarde / bleu pétrole | `#B84336` / `#4D7A5E` / `#CFA042` / `#35627A` |
| Toile claire / crème | Lin clair | `#EFE6D5` |
| Fonte & ombres portées | Anthracite / bleu-ardoise | `#363A40` / `#3B4A62` |
| Laiton & vitrine (`neon`) | Laiton / ambre chaud | `#C99D4A` / `#FFD48A` |

### Points de repère
- **Fourgon de livraison** (4,40 × 1,90 × 2,10 m, crème et bande bleu pétrole) garé en biais près d'un angle : masse claire visible de loin, repère naturel de zone.
- **Bijouterie d'angle** : façade craie, auvent rouge brique, grande vitrine à voler éclairée par l'intérieur et comptoir-caisse.
- **Découpage chromatique des tronçons** : un côté de rue plutôt ocre/brique, l'autre pierre/vert sauge, la placette transversale en bleu-gris/moutarde pour s'orienter sans carte.
- **Placette aux lampadaires** : alignement de lampadaires en fonte et passage piéton net au sol qui marquent l'axe principal.

### Arrière-plan
- Au-dessus des façades jouables de 4 m : deux à trois étages d'immeubles en retrait (volets ouverts, balcons simples en fer forgé, toits en zinc et tuiles, souches de cheminées) pour donner la hauteur de rue en vue derrière le personnage.
- Au bout des perspectives : cimes d'arbres d'un square (`#5E7C4E`, `#7C9456`), mur bas et silhouettes lointaines de toits étagés + tour d'horloge ou halle couverte noyée dans la brume `#E8D9C4`.

---

## 2. Casino

Grande salle de jeux intérieure aux plafonds hauts, rythmée par une colonnade centrale, un carré de tables de roulette et de cartes, un alignement de machines à sous et une zone caisse / vitrines.

### Moment
**Soirée tardive en salle fermée** : atmosphère feutrée et chaleureuse, éclairée par des îlots lumineux dorés sous les lustres et au-dessus des tables, avec des recoins plus calmes en périphérie.

### Lumière principale et d'appoint
- **Principale (`DirectionalLight`)** : éclairage plongeant doux depuis les grands lustres (inclinaison ~18° par rapport à la verticale pour modeler colonnes, statues et tables), teinte champagne `#FFE4B5`, intensité `1.20`.
- **Ambiante (`HemisphereLight`)** : plafond boisé doré `#C9A46E`, rebond de moquette bordeaux `#4A2024`, intensité `0.65` (volontairement contenue pour laisser les halos dessiner les zones).
- **Appoint (carte `pools`)** :
  - Larges halos or chaud (`#FFD27D`) sous chaque lustre et au-dessus des tables de roulette et de cartes (`#FFE8B0`).
  - Liseuses et écrans de machines à sous en ambre et vert émeraude discret (`#D9A441`, `#48B88C` — jamais rose ni magenta).
  - Faisceaux des vigiles blanc-chaud (`#FFF0CC`), nettement lisibles sur la moquette sombre.
- **Liseré / AO** : contre-jour laiton discret (`#6E5028`) ; occlusion ambiante brun-acajou `#2E181A`.

### Brouillard
Voile d'intérieur très léger, brun fumé (`#1C1410`), `THREE.Fog(0x1C1410, 22, 68)`. Accentue la profondeur entre les colonnes et fait ressortir les lustres du fond sans ternir les objets proches.

### Ciel
Espace clos : plafond haut (6,5 à 8 m) à caissons en noyer sombre (`#231814`) et moulures crème/laiton, percé d'une haute verrière centrale sombre ouvrant sur un ciel de nuit bleu-encre (`#0C1320`). `scene.background = 0x140F0D`.

### Matières
- **Sols** : deux surfaces contrastées (peintes dans la `CanvasTexture` du sol) : moquette épaisse bordeaux à discret motif géométrique or mat dans les zones de jeu, et allée centrale en marbre crème veiné avec filets bronze. Au cran moyen/haut, le marbre porte un léger reflet satiné des lustres (sans effet de flaque d'eau) ; au cran bas, sol mat.
- **Architecture** : boiseries noyer et acajou, murs crème fumé, colonnes marbre clair à chapiteaux laiton, rampes d'escalier en laiton et bois sombre.
- **Objets** : drap de table vert émeraude, velours rouge sombre (chaises, cordons de poteaux), laiton brossé (lustres, chariots, poteaux, ferrures), acier anthracite mat (coffre), porcelaine crème/bleu nuit (vases), albâtre ou bronze patiné (statues), boîtiers de machines à sous vert anglais, crème et laiton.
- **Émissif (`neon`)** : globes des lustres, rouleaux et bandeaux lumineux des machines à sous, éclairage interne des vitrines à bijoux et lampes de comptoir.

### Palette

| Rôle | Teinte | Code |
|---|---|---|
| Moquette principale | Bordeaux profond / filet or mat | `#5C1E24` / `#B68B40` |
| Allée centrale | Marbre crème / joint bronze | `#DDD3C0` / `#6B5338` |
| Boiseries & plafond | Noyer / caissons sombre | `#3D261C` / `#231814` |
| Murs & colonnes | Crème fumé / marbre chaud | `#CBBBA0` / `#D8CCB8` |
| Feutre tables de jeu | Vert émeraude | `#1F6B4E` |
| Velours (chaises, cordons) | Cramoisi mat | `#8C232A` |
| Laiton & dorures | Laiton brossé | `#C89B3C` |
| Acier / coffre / ombres | Anthracite / brun-acajou | `#3A3D42` / `#2E181A` |
| Machines & statues | Vert anglais / albâtre / bronze | `#2A4D3E` / `#DFD8CA` / `#7D6E58` |
| Sources (`neon`) | Filament lustre / écran machine / jackpot | `#FFE2A0` / `#FFF3C8` / `#4EC28E` / `#F29F38` |

### Points de repère
- **Grand lustre et table de roulette centrale** (r1,20 × 0,85 m) : point focal doré au croisement des allées de marbre.
- **Allée de colonnes** (r0,40 × 3,20 m) bordée de poteaux à cordon : guide naturellement le regard vers l'escalier à rampe et la mezzanine.
- **Pôle Caisse & Vitrines** : comptoir-caisse en acajou et vitrines à bijoux lumineuses, encadrés par des coffres et un mur boisé plus sobre.
- **Quartier Machines à sous** : rangées serrées sur moquette sombre, identifiables à la répétition de leurs petits écrans crème/émeraude et de leurs chaises.
- **Carré Cartes** : tables rectangulaires (2,00 × 1,10 m) sous cônes de lumière serrés, feutre vert émeraude très lisible.

### Arrière-plan
- **Mezzanine périphérique** en hauteur (balustrades laiton, rideaux lourds bordeaux `#4A181D`, appliques murales chaudes, portes de salons privés) : ferme le volume avec élégance quand la caméra regarde droit devant.
- **Bar du fond** derrière des colonnes : comptoir sombre, étagères rétroéclairées douces et silhouettes simples de verres/bouteilles.
- **Hautes baies drapées / verrière** : laissent deviner la nuit calme bleu-encre (`#0C1320`) et quelques silhouettes d'immeubles très sobres au loin.

---

## 3. Station de métro

Station souterraine symétrique mais immédiatement orientable : **deux quais parallèles**, une **fosse de voies** au centre, une **rame traversable** à quai (16 × 2,60 × 3,00 m, portes ouvertes des deux côtés), une **passerelle métallique** qui enjambe les rails, une ligne de **portiques** et un **couloir technique** latéral.

### Moment
**Heure creuse souterraine** : éclairage artificiel continu, propre et légèrement froid sur les quais, contrasté par un éclairage de service plus chaud dans le couloir technique. En haut de l'escalier de sortie (hors zone jouable), un puits de lumière gris-bleu rappelle la surface.

### Lumière principale et d'appoint
- **Principale (`DirectionalLight`)** : éclairage de voûte blanc-frais (`#DCECF5`), intensité `1.45`, plongeant légèrement incliné (22°) pour détacher les reliefs de la passerelle, de la rame et des distributeurs.
- **Ambiante (`HemisphereLight`)** : voûte claire `#B8CDD9`, rebond béton gris-bleu `#4E5860`, intensité `0.95`.
- **Appoint (carte `pools`)** :
  - Rythme régulier de rampes fluorescentes blanc-neutre le long des deux quais (`#E6F4FA`).
  - **Intérieur de la rame** : bande claire très nette (`#F2F8FC`) qui déborde légèrement par les portes ouvertes sur le quai et attire l'œil vers ce passage clé.
  - **Couloir technique** : changement franc de température avec des appliques de service ambre-sodium (`#F5B864`), qui rendent cette zone reconnaissable instantanément.
  - **Fosse des voies** : plus sombre entre les deux quais, ponctuée de feux de signalisation verts (`#3CC96E`) et rouges (`#E0483E`) près des bouches de tunnel.
- **Liseré / AO** : contre-jour acier froid (`#2D4254`) ; occlusion ambiante gris-ardoise `#28323B`.

### Brouillard
Brume froide de tunnel (`#1E262E`), `THREE.Fog(0x1E262E, 28, 82)`. Garde les deux quais, la rame et la passerelle parfaitement nets tout en engloutissant les deux tunnels au bout des voies dans une profondeur crédible.

### Ciel
Pas de ciel visible en jeu : voûte souterraine / plafond à poutres acier gris-bleu (`#4A5662`) et chemins de câbles. `scene.background = 0x171E25`. Seul le haut de l'escalier de sortie montre un palier éclairé d'un jour pâle (`#C6D8E4`).

### Matières
- **Sols** : granito gris moyen moucheté sur les quais (net et peu contrasté), **bande podotactile jaune de sécurité** le long du vide, béton brut gris dans le couloir technique (avec marquage au sol jaune/noir discret), ballast sombre et traverses mates dans la fosse des voies. Sol mat (`wet: false`).
- **Architecture** : carrelage métro blanc cassé/gris perle sur les piédroits (motif subtil en `CanvasTexture` ou bandeaux nets), poutres et passerelle en acier peint gris-bleu foncé, grillages et portes de service gris-vert.
- **Rame et objets** : aluminium brossé et peinture émaillée sur la rame (intérieur clair, sièges bleu-pétrole, barres jaunes), inox brossé sur les portiques, tôle peinte sur les distributeurs de billets et armoires techniques, caisson vitré sur les plans de ligne, coque rigide sur les valises, plastique jaune/gris sur le chariot de ménage.
- **Émissif (`neon`)** : tubes lumineux des quais, plafonniers de la rame, écrans des distributeurs de billets, caissons lumineux des plans, voyants des portiques, ampoules de service du couloir technique et feux de tunnel.

### Palette

| Rôle | Teinte | Code |
|---|---|---|
| Sol quais | Granito gris moyen | `#8D9499` |
| Bande de sécurité / barres rame | Jaune signalisation | `#E0AE2B` |
| Fosse ballast & traverses | Gris charbon / bois sombre | `#34393E` / `#4D453E` |
| Sol couloir technique | Béton gris froid | `#6C7378` |
| Carrelage murs quais | Blanc cassé froid | `#D8DDE0` |
| Voûte, poutres & passerelle | Acier ardoise | `#4A5662` / `#3C4650` |
| Signalétique Quai A (portiques / guichet) | Bleu ligne | `#2563A8` |
| Signalétique Quai B (couloir technique) | Orange ligne | `#D4622A` |
| Rame (carrosserie / intérieur / sièges) | Alu clair / crème-gris / bleu-pétrole | `#C6CDD2` / `#D4D8DA` / `#2E5875` |
| Armoires & portes techniques | Gris-vert industriel | `#5F706A` |
| Portiques & inox | Acier clair | `#B5BDC2` |
| Valise / chariot ménage | Marine ou bordeaux / jaune seau | `#324A6D` / `#7A3838` / `#E0B432` |
| Sources (`neon`) | Quai / couloir technique / feux tunnel | `#EAF6FF` / `#FFD08A` / `#3CC96E` / `#E0483E` |

### Points de repère
- **La rame traversable (16 m)** : grand volume clair aligné le long du quai, portes ouvertes des deux côtés, intérieur lumineux qui sert de raccourci et de repère central.
- **La passerelle métallique** : traverse toute la largeur au-dessus des voies ; ses escaliers et rampes découpent la silhouette haute de la station.
- **Code couleur Quai A / Quai B** : bandeau mural continu bleu (`#2563A8`) côté Quai A (zone portiques, distributeurs de billets, guichet/caisse à voler) et orange (`#D4622A`) côté Quai B (accès au couloir technique ambré et aux armoires techniques).
- **Ligne de portiques** : barrière visuelle nette entre la salle d'échange (point à voler : caisse-enregistreuse du kiosque ou vitrine de galerie) et les quais.
- **Feux de tunnel** : vert d'un côté de la station, rouge de l'autre, donnant un axe nord/sud immédiat.

### Arrière-plan
- **Deux bouches de tunnel** aux extrémités des voies : voussoirs sombres, câbles longitudinaux, rails fuyants et signaux lumineux qui s'effacent dans le brouillard `#1E262E`.
- **Escalier de sortie** derrière les portiques : volée montante vers une grille haute baignée d'une lueur de surface gris-bleu `#C6D8E4`.
- **Locaux techniques visibles derrière grilles** dans le couloir technique : conduits de ventilation, tuyaux peints et racks électriques non accessibles qui donnent du relief au sous-sol.

---

## 4. Lisibilité des objets-déguisements (règles Prop Hunt)

Les objets-déguisements doivent rester **immédiatement identifiables comme formes** tout en permettant à un voleur immobile de **se fondre dans le décor** sans sauter aux yeux.

1. **Un seul traitement lumineux pour le décor et les déguisements**
   - Les objets fixes du décor et les objets portés par les voleurs partagent exactement le même maillage GLB, le même matériau `mat` (`COLOR_0`), la même carte `pools` et les mêmes ombres.
   - Aucun contour permanent, aucune brillance supplémentaire et aucune couleur saturée « jeu vidéo » sur un objet-déguisement : un chevalet, une chaise ou une valise immobile doit être indiscernable de son double fixe.
2. **Hiérarchie de luminance en trois plans**
   - **Sol** : valeur moyenne-basse et faible saturation, motif discret. Les silhouettes posées au sol se lisent par leur contour et leur ombre, pas par un fond criard.
   - **Bande murale de 0 à 2,1 m** (hauteur d'œil en vue 3e personne) : soubassements calmes et aplats lisibles ; les détails riches (enseignes, moulures, bandeaux, affiches hautes) commencent au-dessus de 2,1 m pour ne pas noyer la silhouette d'un joueur ou d'un objet contre un mur.
   - **Objets-déguisements** : silhouettes nettes, biseaux qui accrochent la lumière directionnelle, et contraste interne sobre entre 2 ou 3 teintes de la map (ex. bois sombre + ardoise, carrosserie + pneu anthracite, seau jaune + châssis gris) afin qu'ils restent lisibles même dans une zone ombragée.
3. **Ombres de contact équitables à tous les crans de qualité**
   - Un objet sans ombre au sol trahirait un joueur caché (ou inversement). Même au cran bas, **tous les objets-déguisements** (fixes et portés) et les personnages conservent leur ombre portée / tache de contact, alors que les grands décors périphériques peuvent désactiver `castShadow`.
4. **Séparation claire des rôles fonctionnels**
   - **Points à voler (`vitrine`, `caisse`)** : seuls éléments fixes à posséder un appel lumineux doux en état `plein` (éclairage interne `neon` chaud de la vitrine / voyant de caisse), éteint dès le passage à l'état `vide`.
   - **Vigiles et voleurs démasqués** : leur mouvement, leur posture humaine et (pour les vigiles) le cône de lampe torche sur le sol les distinguent immédiatement des objets statiques.

---

## 5. Synthèse technique pour l'intégration (`stage.ts`, `light.ts`, `postfx.ts`)

| Paramètre | Rue marchande | Casino | Station de métro |
|---|---|---|---|
| `scene.background` | `#E8D9C4` (+ dôme ciel) | `#140F0D` | `#171E25` |
| `scene.fog` | `#E8D9C4`, `42 → 115` | `#1C1410`, `22 → 68` | `#1E262E`, `28 → 82` |
| `HemisphereLight` | `#8EC5E8` / `#C99A72`, `1.15` | `#C9A46E` / `#4A2024`, `0.65` | `#B8CDD9` / `#4E5860`, `0.95` |
| `DirectionalLight` | `#FFD8A8`, `2.35`, élév. `26°` | `#FFE4B5`, `1.20`, élév. `72°` | `#DCECF5`, `1.45`, élév. `68°` |
| Halos `pools` | Discrets (vitrines à l'ombre) | Forts (lustres or, tables, machines) | Moyens-forts (néons froids, couloir ambre, rame) |
| Reflet sol (`wet`) | Non (sec) | Optionnel sur l'allée marbre (cran moyen/haut) | Non (sec) |
| Teinte `rim` (`light.ts`) | `#4A3C2A` (très doux) | `#402E18` (laiton) | `#1C2A36` (acier froid) |
| Teinte AO (`postfx.ts`) | `#3B4A62` | `#2E181A` | `#28323B` |

### Points d'attention
- La teinte d'occlusion (`common/three/postfx.ts`) et le liseré (`theheist/place.ts`) sont des réglages par lieu : `theheist/ambiance.ts`.
- **Budget cran bas (laptop iGPU)** : `PostFx` désactivé, `rich = 0`, 1 seule `DirectionalLight` à carte d'ombres `1024`, 0 lumière ponctuelle, et 1 seule passe de texture au sol (`CanvasTexture` générée une fois au chargement de la map).

---

## 6. Version pénombre / nuit (règle de lumière)

La lumière devient une mécanique de jeu : un joueur n'est visible que lorsqu'il est éclairé, et les vigiles fouillent les zones sombres à la lampe torche (Tireur : portée ~14 m, demi-angle 14° ; Costaud : portée ~8 m, demi-angle 30° ; fusée éclairante au sol 8 s ; éclairs de tir).

### Principes communs
- **Jamais de noir complet** : les murs, encadrements de portes, escaliers et passages restent toujours lisibles sur un écran de laptop même disjoncteur coupé (plan ambiant minimum calibré autour de `hemi` 0,44–0,48).
- **Chemins éclairés et chemins sombres** : les lampes forment des îlots francs (rayons 3,4 à 6,4 m) séparés par de vrais couloirs d'ombre reliant cibles, sorties et tableau électrique.
- **Commutation individuelle** : chaque lampe porte `zone` (interrupteur mural), `mains` (coupée par le disjoncteur) et `solid` (incassable vs cassable), avec état éteint sur les parties lumineuses des décors.
- **Repères sans étiquettes** : les étiquettes HUD disparaissant, chaque zone est identifiable à l'œil nu par ses repères architecturaux et sa température lumineuse.

### Réglages de base proposés (`ambiance.ts`, à caler sur le nouveau calcul)

| Paramètre | Rue marchande (nuit) | Casino (fermé) | Station de métro (secours) |
|---|---|---|---|
| Moment | Nuit claire, lune bleutée douce | Salle fermée après service, veilleuses | Fin de service, éclairage de secours froid |
| `scene.background` | `#0C1320` (+ dôme nuit) | `#0C0908` | `#0C1116` |
| Ciel (`sky`) | Zénith `#09101A`, mi-ciel `#132033`, horizon `#203247` | Clos (`null`) | Clos (`null`) |
| `fog` | `#101926`, `26 → 82` | `#120D0B`, `20 → 62` | `#10171E`, `24 → 72` |
| `hemi` (ciel / sol / force) | `#3B5880` / `#222E3D`, `0.50` | `#4D3E32` / `#26181B`, `0.48` | `#3A4F5E` / `#202A33`, `0.46` |
| `sun` (lune ou voûte faible) | `#8AB2E6`, `0.45`, oblique | `#9A8262`, `0.26`, plongeant | `#7A99AD`, `0.30`, plongeant |
| Lampes principales (`mains: true`) | Lampadaires & vitrines ambre `#FFCF82` / `#FFE4B0` (`0.65–0.95`, r 4–5,2 m) | Tables & podium `#FFD59A` (`0.90–1.05`, r 4,2–6,4 m), machines `#FFC878` (`0.58`) | Rampes quais `#D2EAF5` (`0.60–0.90`, grésillement léger), couloir technique `#E6A256` (`0.36`, presque noir) |
| Veilleuses (`mains: false`) | Sorties galerie, cour et fourgon `#A8D8B0` (`0.38–0.42`, r 3,4–3,8 m) | Sorties & escalier `#A8D8B0` / `#D9A86C` (`0.35–0.38`, r 3,4–3,6 m) | Sorties `#9CE8B4` (`0.36`), feux tunnel `#58C97E` / `#E0584A` (`0.45`) |
| `rim` / `shade` (AO) | `#2A3E58` / `#141D2B` | `#4E3922` / `#1D1013` | `#223646` / `#141C24` |
| Torches vigiles (`torch`) | `#FFF1D0` (chaud, tranche sur la lune bleue) | `#FFF3D8` (ivoire, tranche sur le bordeaux sombre) | `#F2FAFF` (blanc franc sur le béton froid) |

### Repères visuels et zones d'ombre clés
- **Rue** : guirlandes éteignables, plaques bleues `RUE DES ARCADES`, horloge de la Galerie, quatre boutiques distinctes (Bijoux, Disques/vinyles, Bar/ardoise, Brocante), antenne rouge sur la terrasse, conduits électriques menant au disjoncteur `(9,6 ; 23,02)` dans la ruelle sombre.
- **Casino** : couronne-horloge 4 faces sur la colonne centrale, tables de jeu en îlots lumineux cassables, aile Machines ouest (affiches 777, rangées laiton, mur ouest sombre vers sortie `1,9 ; 26,4`), aile Bar est (tireuse, bouteilles, conduits vers le disjoncteur `34,17 ; 26,6` dans le coin sombre), balcon VIP champagne, coulisses à tuyaux et coffre zébré.
- **Métro** : quai A bleu / quai B orange, fosse sombre entre les quais, feux de tunnel vert/rouge fixes pour s'orienter même disjoncteur coupé, couloir technique nord quasi noir à deux appliques ambre faibles.
