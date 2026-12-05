# Raccourci iPhone : enregistrer chaque paiement Apple Pay dans Grand Livre

Chaque fois que tu paies avec ta carte Boursobank via Apple Pay, un raccourci dépose le paiement dans la boîte de réception de ton dépôt privé `grand-livre-data`. Grand Livre l'ajoute à sa synchronisation suivante, c'est-à-dire à la prochaine ouverture de l'app, ou avec **Réglages → Paiements Apple Pay → Vérifier maintenant**.

Le raccourci ne voit que les paiements Apple Pay, à partir du jour où tu l'actives. Les prélèvements et virements restent gérés par les récurrences. Le reste se saisit à la main.

Les libellés ci-dessous sont ceux de l'app Raccourcis en français ; un mot peut légèrement différer selon la version d'iOS.

---

## Avant de commencer

### 1. Le compte qui reçoit les paiements

Dans Grand Livre : **Comptes**, modifie ton compte courant Boursobank, coche **« Reçoit les paiements Apple Pay »** et enregistre.

### 2. Un jeton GitHub réservé au raccourci

Sur github.com, connecté : photo de profil → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.

| Réglage | Valeur |
|---|---|
| Token name | `Raccourci Apple Pay` |
| Expiration | 6 à 12 mois (note la date pour le renouveler) |
| Repository access | **Only select repositories** → `grand-livre-data` uniquement |
| Permissions → Repository permissions → **Contents** | **Read and write** |

Clique sur **Generate token** et copie-le. Ce jeton n'ouvre que `grand-livre-data` : ni ta banque, ni ton dépôt public, ni rien d'autre. Ne l'envoie à personne. Tu vas le coller une seule fois, dans le raccourci.

### 3. L'adresse de la boîte de réception

Dans Grand Livre, **Réglages → Paiements Apple Pay**, note la ligne « Boîte de réception ». Avec les réglages habituels, c'est `apple-pay-inbox`, à la racine de `grand-livre-data`.

### 4. (Facultatif) Une deuxième carte, par exemple une carte restaurant Pluxee

1. Dans Grand Livre, crée un compte pour cette carte (par exemple `Pluxee`) avec son solde actuel. **Ne coche pas** « Compte par défaut des paiements Apple Pay » : le compte par défaut reste ton compte courant.
2. Dans le champ **Carte Apple Pay de ce compte**, écris le nom de la carte tel qu'il apparaît dans Wallet (par exemple `Pluxee`). La comparaison ignore les majuscules et les accents ; `Pluxee` reconnaît aussi « Carte Pluxee ».
3. Dans l'automatisation ci-dessous, à l'étape **Lorsque je touche**, coche **aussi** cette carte. Une seule automatisation suffit pour les deux cartes.

Les paiements dont la carte correspond à un compte vont sur ce compte ; les autres vont sur le compte par défaut. Chaque dépense Apple Pay affiche sa carte (« Apple Pay · Pluxee ») : au premier paiement, vérifie qu'elle est sur le bon compte.

---

## Créer l'automatisation

App **Raccourcis** → onglet **Automatisation** → **+** (ou **Nouvelle automatisation**).

1. Fais défiler la liste et choisis **Transaction**.
2. **Lorsque je touche** : sélectionne **uniquement ta carte Boursobank**. Laisse toutes les catégories et tous les commerçants.
3. Choisis **Exécuter immédiatement**. Désactive **« Me notifier lors de l'exécution »** : c'est le raccourci qui enverra sa propre notification, plus claire.
4. **Suivant** → **Nouveau raccourci vide**.

Ajoute ensuite les actions suivantes, dans l'ordre, avec la barre de recherche en bas de l'écran.

### Action 1 : la date du paiement

- **Date actuelle**.
- **Formater la date** : Date actuelle → Format de date **Personnalisé** → `yyyy-MM-dd'T'HH:mm:ss`.
- Touche le résultat → **Renommer** → `DatePaiement`.

### Action 2 : le nom du fichier

- **Formater la date** : Date actuelle → Format **Personnalisé** → `yyyyMMdd-HHmmss`. Renomme le résultat `Horodatage`.
- **Nombre aléatoire** : entre `1000` et `9999`. Il évite que deux paiements dans la même seconde portent le même nom.

### Action 3 : le contenu du paiement

**Dictionnaire**, avec 4 éléments de type **Texte** :

| Clé | Valeur |
|---|---|
| `montant` | variable **Entrée du raccourci**, puis touche-la et choisis **Montant** |
| `commercant` | **Entrée du raccourci** → **Commerçant** |
| `carte` | **Entrée du raccourci** → **Carte** (ou « Carte ou carte de transport ») |
| `date` | variable **DatePaiement** |

Écris `commercant` **sans cédille** dans la clé. L'app accepte les deux formes, mais c'est plus sûr.

### Action 4 : mise en forme pour GitHub

- **Texte** : insère la variable **Dictionnaire**. Le texte obtenu est le paiement au format JSON.
- **Encoder en base64** : entrée **Texte**, puis touche **Afficher plus** → **Sauts de ligne : Aucun**.

### Action 5 : dépôt dans la boîte de réception

**Obtenir le contenu de l'URL** :

- **URL**, sur une seule ligne :
  `https://api.github.com/repos/TON-COMPTE-GITHUB/grand-livre-data/contents/apple-pay-inbox/` suivi de la variable **Horodatage**, de `-`, de la variable **Nombre aléatoire**, puis de `.json`.
  On obtient par exemple `…/apple-pay-inbox/20261205-104200-4821.json`.
  Remplace `TON-COMPTE-GITHUB` par ton identifiant GitHub. Si la boîte indiquée dans les Réglages est dans un sous-dossier, adapte `apple-pay-inbox/`.
- **Afficher plus** → **Méthode : PUT**.
- **En-têtes** (Ajouter un nouvel en-tête, trois fois) :

  | Clé | Valeur |
  |---|---|
  | `Authorization` | `Bearer ` suivi de ton jeton (un espace après Bearer) |
  | `Accept` | `application/vnd.github+json` |
  | `X-GitHub-Api-Version` | `2022-11-28` |

- **Corps de la requête : JSON**, avec 3 champs de type **Texte** :

  | Clé | Valeur |
  |---|---|
  | `message` | `Paiement Apple Pay` |
  | `content` | variable **Texte encodé en base64** (résultat de l'action 4) |
  | `branch` | `main` |

### Action 6 : la notification

- **Obtenir la valeur du dictionnaire** : clé `content` dans **Contenu de l'URL**.
- **Si** : Valeur du dictionnaire **a une valeur**
  - **Afficher une notification** : `✓ ` + Entrée du raccourci → Montant + ` chez ` + Entrée du raccourci → Commerçant + ` enregistré dans Grand Livre`.
- **Sinon**
  - **Obtenir la valeur du dictionnaire** : clé `message` dans **Contenu de l'URL**.
  - **Afficher une notification** : `⚠️ Paiement NON enregistré (` + Valeur du dictionnaire + `) : saisis-le à la main dans Grand Livre`.
- **Fin du Si**.

Donne un nom au raccourci, par exemple `Grand Livre — Apple Pay`, puis **OK**.

---

## Tester

1. Fais un **vrai petit paiement** avec Apple Pay et ta carte Boursobank (une baguette suffit).
2. Tu dois recevoir : « ✓ 1,20 € chez … enregistré dans Grand Livre ».
3. Ouvre Grand Livre → **Réglages → Paiements Apple Pay → Vérifier maintenant**. La dépense apparaît dans **Transactions** avec le badge « Apple Pay ». Classe-la : les suivantes chez ce commerçant arriveront déjà classées.

Si la notification affiche « NON enregistré » :

| Message | Cause probable |
|---|---|
| `Bad credentials` | Jeton mal collé ou expiré. Vérifie l'en-tête `Authorization: Bearer …` |
| `Not Found` | Identifiant GitHub ou nom du dépôt erroné dans l'URL, ou jeton sans accès à `grand-livre-data` |
| `Resource not accessible by personal access token` | La permission **Contents** n'est pas en **Read and write** |
| `Invalid request` ou `content is not valid Base64` | Action 4 : vérifie **Sauts de ligne : Aucun** |

Sans réseau au moment du paiement, l'action 5 échoue et iOS affiche une erreur à la place de la notification. Saisis alors ce paiement à la main. À vérifier lors de tes premiers essais : comment iOS signale exactement cet échec.

Si un paiement arrive sans montant ou sans commerçant, Grand Livre le laisse dans la boîte et le signale dans **Réglages → Paiements Apple Pay** (« Illisible, laissé dans la boîte »). Envoie-moi alors une capture : on ajustera le raccourci.

---

## Sécurité

- **Ne partage jamais ce raccourci** (lien iCloud, AirDrop) : il contient ton jeton en clair.
- **iPhone perdu ou volé** : sur github.com → Settings → Developer settings → Fine-grained tokens, **supprime** le jeton « Raccourci Apple Pay ». Le raccourci ne peut plus rien écrire.
- **À l'expiration du jeton**, les notifications « NON enregistré : Bad credentials » apparaissent. Crée un nouveau jeton et remplace-le dans l'en-tête `Authorization`.
- **Ce raccourci ne fait qu'une chose** : il dépose un fichier dans ton dépôt privé. Il ne peut ni lire ta banque, ni payer, ni rien débiter.
- **Active la validation en deux étapes** sur ton compte GitHub, si ce n'est pas déjà fait.

## Pour rappel : une seule source par dépense

| Dépense | Comment elle arrive dans Grand Livre |
|---|---|
| Paiement avec l'iPhone (Apple Pay) | Automatiquement, par ce raccourci |
| Prélèvement ou virement régulier | Une récurrence |
| Le reste (chèque, retrait, carte physique…) | À la main |

Ne saisis pas à la main un paiement Apple Pay : il apparaîtrait deux fois.
