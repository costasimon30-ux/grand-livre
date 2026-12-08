/* Grand Livre — service worker.
   Rend l'application utilisable sans réseau après une première ouverture.

   Principe : l'application s'ouvre tout de suite avec la copie gardée sur
   l'appareil, sans attendre le réseau (métro, magasin). En même temps, la
   dernière version déployée est téléchargée en arrière-plan et rangée pour la
   prochaine ouverture ; si elle diffère, la page affiche « Nouvelle version »
   avec un bouton pour recharger tout de suite. Pas de numéro de version à
   changer à la main.

   Les appels à l'API GitHub ne sont jamais mis en cache : des données
   financières périmées seraient pires que pas de données du tout. */

var CACHE_NAME = 'grand-livre-v2';
var SHELL = ['./', './index.html', './manifest.json', './icon-180.png', './icon-192.png', './icon-512.png'];

self.addEventListener('install', function(event){
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache){
      /* addAll échoue en bloc si un seul fichier manque : on tolère les absents */
      return Promise.all(SHELL.map(function(url){
        return cache.add(new Request(url, {cache:'reload'})).catch(function(){ return null; });
      }));
    }).then(function(){ return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function(event){
  event.waitUntil(
    caches.keys().then(function(names){
      return Promise.all(names.filter(function(n){ return n !== CACHE_NAME; })
                             .map(function(n){ return caches.delete(n); }));
    }).then(function(){ return self.clients.claim(); })
  );
});

function store(req, res){
  if(!res || res.status !== 200) return Promise.resolve();
  var copy = res.clone();
  return caches.open(CACHE_NAME).then(function(c){ return c.put(req, copy); });
}

/* Prévient la page qui est en train de s'ouvrir. Elle peut ne pas exister
   encore quand la nouvelle version arrive (réseau rapide) : on réessaie un
   court moment ; sans identifiant, on prévient toutes les fenêtres. */
function notifyUpdate(clientId){
  var msg = {type:'grand-livre-update'};
  if(!clientId){
    return self.clients.matchAll({type:'window', includeUncontrolled:true}).then(function(list){
      list.forEach(function(client){ client.postMessage(msg); });
    });
  }
  var tries = 0;
  return new Promise(function(resolve){
    (function attempt(){
      self.clients.get(clientId).then(function(client){
        if(client){ client.postMessage(msg); resolve(); }
        else if(++tries < 50) setTimeout(attempt, 100);
        else resolve();
      }, resolve);
    })();
  });
}

/* La copie de l'appareil tout de suite ; le réseau la remplace pour la fois
   suivante. Sans copie (première ouverture), on attend le réseau. */
function cacheThenRefresh(event, req, fallbackUrl, watch){
  var cachedPromise = caches.match(req).then(function(hit){
    return hit || (fallbackUrl ? caches.match(fallbackUrl) : null);
  });
  var networkPromise = fetch(req);
  var refresh = Promise.all([cachedPromise, networkPromise]).then(function(both){
    var cached = both[0], fresh = both[1];
    if(!fresh || fresh.status !== 200) return;
    var compare = watch && cached ? Promise.all([cached.clone().text(), fresh.clone().text()]) : null;
    return store(req, fresh).then(function(){
      if(!compare) return;
      return compare.then(function(texts){ if(texts[0] !== texts[1]) return notifyUpdate(event.resultingClientId || event.clientId); });
    });
  }).catch(function(){});
  event.waitUntil(refresh);
  return cachedPromise.then(function(cached){
    if(cached) return cached.clone();
    return networkPromise.catch(function(){ return Response.error(); });
  });
}

self.addEventListener('fetch', function(event){
  var req = event.request;
  if(req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch(e){ return; }

  /* Les données passent toujours par le réseau, jamais par le cache. */
  if(url.hostname === 'api.github.com') return;

  var sameOrigin = url.origin === self.location.origin;
  var isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  var isNavigation = req.mode === 'navigate' || (sameOrigin && req.destination === 'document');

  if(isNavigation){ event.respondWith(cacheThenRefresh(event, req, './index.html', true)); return; }
  if(sameOrigin || isFont){ event.respondWith(cacheThenRefresh(event, req, null, false)); }
});
