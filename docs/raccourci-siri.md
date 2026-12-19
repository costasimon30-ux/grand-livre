# Raccourci Siri : « Dis Siri, combien il me reste ? »

Siri te lit le point du jour, sans ouvrir Grand Livre. Par exemple :

> Point du lundi 7 décembre. Il te reste 32 euros 81 par jour jusqu'à la paie du 28 décembre. Solde BoursoBank : 709 euros 14. Pluxee : 25 euros disponibles aujourd'hui. 2 tâches pour aujourd'hui. 6 articles sur la liste de courses.

**Comment ça marche.** À chaque synchronisation, Grand Livre dépose un petit fichier `resume-siri.json` dans ton dépôt privé `grand-livre-data`. Le raccourci lit ce fichier et le dit à voix haute.

**Ce qu'il faut savoir avant de commencer.**
- Le résumé date de la dernière synchronisation, et la phrase commence par sa date. Si tu n'as pas ouvert l'app depuis hier, Siri te donne le point d'hier.
- Le raccourci **lit** seulement un fichier de ton dépôt privé. Il ne touche ni à ta banque ni à tes données.

Les libellés ci-dessous sont ceux de l'app Raccourcis en français. Un mot peut légèrement différer selon la version d'iOS.

---

## Avant de commencer

1. **Le résumé est-il activé ?** Dans Grand Livre, va dans **Réglages → Siri**. La case **« Préparer le résumé pour Siri »** doit être cochée ; elle l'est par défaut.
2. **Copie l'adresse.** Dans cette même section, copie l'adresse affichée sous « Adresse à coller dans le raccourci ». Elle ressemble à `https://api.github.com/repos/TON-COMPTE/grand-livre-data/contents/resume-siri.json`.
3. **Choisis un jeton.** Tu peux réutiliser le jeton du raccourci Apple Pay : il a déjà accès à `grand-livre-data`. Tu peux aussi en créer un nouveau, limité à `grand-livre-data`, permission **Contents : Read-only**, avec une date d'expiration.

---

## Créer le raccourci

App **Raccourcis** → onglet **Raccourcis** → **+**.

### 1. Lire le résumé

Ajoute l'action **Obtenir le contenu de l'URL**.

- **URL** : colle l'adresse copiée à l'étape « Avant de commencer ».
- **Afficher plus** → **Méthode : GET**.
- **En-têtes** : touche **Ajouter un nouvel en-tête** trois fois.

  | Clé | Valeur |
  |---|---|
  | `Authorization` | `Bearer ` suivi de ton jeton (un espace après Bearer) |
  | `Accept` | `application/vnd.github.raw+json` |
  | `X-GitHub-Api-Version` | `2022-11-28` |

  L'en-tête `Accept` en `raw` est important : sans lui, GitHub renvoie le fichier encodé, et Siri lirait une suite de lettres.

### 2. Récupérer la phrase

Ajoute **Obtenir la valeur du dictionnaire**, clé `phrase`, dans **Contenu de l'URL**.

### 3. La dire à voix haute

Ajoute **Énoncer le texte**, avec **Valeur du dictionnaire**.

### 4. Le nom du raccourci

Touche le nom en haut, choisis **Renommer** et écris `Combien il me reste`. Ce nom est la phrase à dire à Siri.

---

## Tester

1. Ouvre Grand Livre et tire la vue d'ensemble vers le bas pour synchroniser. Dans **Réglages → Siri**, « Dernier résumé envoyé » doit afficher l'heure.
2. Dis **« Dis Siri, combien il me reste ? »**.

Si Siri lit un message d'erreur au lieu du point du jour :

| Ce que tu entends | Cause probable |
|---|---|
| « Bad credentials » | Jeton mal collé ou expiré. Vérifie l'en-tête `Authorization: Bearer …`. |
| « Not Found » | Adresse erronée, jeton sans accès à `grand-livre-data`, ou aucun résumé encore envoyé : synchronise d'abord l'app. |
| Une longue suite de lettres | L'en-tête `Accept` n'est pas `application/vnd.github.raw+json`. |

---

## Bonus : sur l'écran d'accueil ou en widget

Dans l'éditeur du raccourci, touche le nom puis **Ajouter à l'écran d'accueil**. Tu peux aussi l'ajouter au widget **Raccourcis** : un toucher, et Siri te lit le point.

## Sécurité

- **Ne partage pas ce raccourci** : il contient ton jeton en clair.
- **iPhone perdu ou volé** : supprime le jeton sur github.com (Settings → Developer settings → Fine-grained tokens).
- **Pour arrêter le résumé** : décoche la case dans **Réglages → Siri**. Le dernier fichier reste dans le dépôt privé jusqu'à ce que tu le supprimes.
