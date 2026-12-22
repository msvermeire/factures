'use strict';
const $ = s => document.querySelector(s), vue = $('#vue'), fiche = $('#fiche');
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const TITRES = { apayer: 'À payer', paye: 'Payé', budget: 'Budget' };
const range = { lire: c => { try { return localStorage.getItem(c); } catch (e) { return null; } }, ecrire: (c, v) => { try { localStorage.setItem(c, v); } catch (e) {} } };
let code = null, cache = 0, cle = null, etat = null, onglet = 'apayer', nMois = 0, limite = 40, occupe = false, recherche = '', periode = 'mois', filtre = null;

const h = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const euros = v => v == null ? 'Montant ?' : v.toLocaleString('fr-BE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[\u202f\u00a0.](?=\d{3})/g, '\u00a0') + '\u00a0€';
const rond = v => Math.round(v).toLocaleString('fr-BE').replace(/[\u202f\u00a0.]/g, '\u00a0') + '\u00a0€';
const jourCourt = d => d ? parseInt(d.slice(8), 10) + ' ' + MOIS[+d.slice(5, 7) - 1] + (d.slice(0, 4) !== etat.aujourdhui.slice(0, 4) ? ' ' + d.slice(0, 4) : '') : '';
const nomMois = m => MOIS[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
const maj = t => t.charAt(0).toUpperCase() + t.slice(1);
const ecart = d => Math.round((Date.parse(d) - Date.parse(etat.aujourdhui)) / 864e5);

/* Connexion : le lien personnel contient « identifiant.clé » */
function lireCode(t) { const m = /([\w-]{30,})\.([0-9a-f]{40})\s*$/.exec(t || ''); return m && { s: m[1], k: m[2] }; }
function memoriser(c) {
  cle = c; range.ecrire('cle', JSON.stringify(c));
  if ('caches' in window) caches.open('acces').then(x => x.put('cle', new Response(JSON.stringify(c))));
}
async function appeler(action, d) {
  const r = await fetch('https://script.google.com/macros/s/' + cle.s + '/exec', { method: 'POST', body: JSON.stringify(Object.assign({ k: cle.k, code, action }, d)) });
  const j = await r.json();
  if (j.erreur === 'code') throw Object.assign(new Error('code'), { metier: true, info: j });
  if (j.erreur) throw Object.assign(new Error(j.erreur), { metier: true });
  return j;
}
async function agir(action, d, message) {
  if (occupe) return false;
  occupe = true; $('#roue').textContent = '↻'; $('#roue').className = 'tourne';
  document.querySelectorAll('dialog button').forEach(b => b.disabled = true);
  try {
    etat = await appeler(action, d); if (d && d.nouveauCode) code = d.nouveauCode;
    if (fiche.open && action !== 'etat') fiche.close();
    if (message) informer(message);
    pastille(); if (!fiche.open) dessiner();
    return true;
  } catch (e) {
    if (e.message === 'acces') { cle = null; range.ecrire('cle', ''); connexion("Ce lien n'est plus valable. Demande un nouveau lien."); }
    else if (e.message === 'code') verrouiller(e.info);
    else informer(e.metier ? e.message : 'Pas de connexion. Réessaie dans un instant.');
    return false;
  } finally {
    occupe = false; $('#roue').textContent = 'Actualiser'; $('#roue').className = '';
    document.querySelectorAll('dialog button').forEach(b => b.disabled = false);
  }
}
let minuterie;
function informer(t) { const i = $('#info'); (fiche.open ? fiche : document.body).append(i); i.textContent = t; i.hidden = false; clearTimeout(minuterie); minuterie = setTimeout(() => i.hidden = true, 4500); }
function pastille() { if (navigator.setAppBadge) (etat.apayer.length ? navigator.setAppBadge(etat.apayer.length) : navigator.clearAppBadge()).catch(() => {}); }

/* Écrans */
function dessiner() {
  if (!cle) return connexion();
  if (!code) return verrouiller();
  $('#titre').textContent = TITRES[onglet]; $('nav').hidden = $('#actualiser').hidden = false; $('#reglages').hidden = !(etat && etat.reglages);
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.o === onglet));
  if (!etat) { vue.innerHTML = '<p class="vide">Chargement de vos factures…</p>'; return; }
  vue.innerHTML = { apayer: vueAPayer, paye: vuePaye, budget: vueBudget }[onglet]();
}
function delai(f) {
  if (!f.echeance) return f.enLecture ? '<small>Lecture en cours, reviens dans 15 minutes</small>' : '<small class="u">Échéance à compléter</small>';
  const j = ecart(f.echeance);
  if (j < 0) return `<small class="u">En retard, échéance le ${jourCourt(f.echeance)}</small>`;
  if (j <= 3) return `<small class="u">${j ? j === 1 ? 'Demain' : 'Dans ' + j + ' jours' : "Aujourd'hui"}</small>`;
  return `<small>Avant le ${jourCourt(f.echeance)}</small>`;
}
function vueAPayer() {
  const l = etat.apayer, t = l.reduce((s, f) => s + (f.montant || 0), 0);
  return invitation() + (l.length ? `<div class="somme"><b class="n">${euros(t)}</b><span>${l.length} facture${l.length > 1 ? 's' : ''} en attente</span></div>
  <div class="liste">${l.map(f => `<button class="l" data-facture="${h(f.id)}"><span>${h(f.fournisseur)}${delai(f)}${f.double ? '<small class="u">Peut-être déjà payée</small>' : ''}</span><span class="n">${euros(f.montant)}</span></button>`).join('')}</div>`
    : '<p class="vide">Rien à payer pour le moment.<br>Les nouvelles factures du dossier « A payer » arrivent ici.</p>');
}
const PASTILLE = ['M', 'Ma', 'C'];
const pastilleDe = p => { const i = etat.payeurs.indexOf(p); return `<span class="r ${i < 0 ? 'cx' : 'c' + i}" aria-hidden="true">${i < 0 ? '?' : PASTILLE[i]}</span>`; };
function quiAPaye() {
  const an = etat.aujourdhui.slice(0, 4), debut = periode === 'mois' ? etat.aujourdhui.slice(0, 7) : an, s = {};
  const ajouter = (p, v) => { s[p || ''] = (s[p || ''] || 0) + (v || 0); };
  etat.paye.forEach(f => { if ((f.le || f.date || '').startsWith(debut)) ajouter(f.par, f.montant); });
  (etat.coches || []).forEach(c => { if (c.mois.startsWith(debut)) ajouter(c.par, c.montant); });
  const total = Object.values(s).reduce((a, b) => a + b, 0), l = etat.payeurs.concat(s[''] ? [''] : []);
  const c = p => p ? 'c' + etat.payeurs.indexOf(p) : 'cx';
  return `<div class="bascule"><button data-periode="mois" aria-pressed="${periode === 'mois'}">Ce mois-ci</button><button data-periode="annee" aria-pressed="${periode === 'annee'}">${an}</button></div>
  <div class="qui"><p class="tot"><b class="n">${euros(total)}</b>payés ${periode === 'mois' ? 'en ' + nomMois(debut) : 'en ' + an}</p>
  ${total ? `<div class="part" aria-hidden="true">${l.filter(p => s[p]).map(p => `<i class="${c(p)}" style="flex:${s[p]}"></i>`).join('')}</div>` : ''}
  ${l.map(p => `<button class="pers" data-filtre="${h(p || '?')}" aria-pressed="${filtre === (p || '?')}">${pastilleDe(p)}<span>${h(p || 'Pas encore noté')}</span><span class="n">${euros(s[p] || 0)}</span><small>${total ? Math.round((s[p] || 0) / total * 100) : 0} %</small></button>`).join('')}</div>`;
}
const lignesPaye = () => {
  const q = recherche.toLowerCase(), l = etat.paye.filter(f => (f.fournisseur + ' ' + euros(f.montant) + ' ' + (f.par || '')).toLowerCase().includes(q) && (!filtre || !etat.droits.repartition || (f.par || '?') === filtre));
  return (l.length ? '<div class="liste">' + l.slice(0, limite).map(f => `<button class="l" data-paye="${h(f.id)}">${etat.droits.payeur ? pastilleDe(f.par) : ''}<span>${h(f.fournisseur)}${f.le ? `<small>${f.par ? h(f.par) + ', le' : 'Payé le'} ${jourCourt(f.le)}</small>` : `<small>Facture du ${jourCourt(f.date)}</small>`}</span><span class="n">${euros(f.montant)}</span></button>`).join('') + '</div>' : '<p class="vide">Aucune facture trouvée.</p>')
    + (l.length > limite ? '<p><button class="s w" data-plus>Voir les suivantes</button></p>' : '');
};
function vuePaye() { return (etat.droits.repartition ? quiAPaye() : '<p style="margin:4px"></p>') + `<h2>${filtre && etat.droits.repartition ? (filtre === '?' ? 'Payeur pas encore noté' : 'Payé par ' + h(filtre)) : 'Toutes les factures'}</h2><input type="search" id="chercher" placeholder="Chercher un fournisseur" aria-label="Chercher un fournisseur" value="${h(recherche)}" style="margin:0 0 14px"><div id="lignes">${lignesPaye()}</div>`; }
function vueBudget() {
  const b = etat.budget, m = b[nMois], max = Math.max(...b.map(x => x.total), 1);
  const E = { payee: 'Payé', recue: 'Facture reçue', prevue: 'Prévu', fixe: 'Dépense fixe', budget: 'Budget du mois' };
  const ligne = l => {
    const j = l.jour ? ', le ' + parseInt(l.jour.slice(8), 10) : '';
    const c = `<span>${h(l.nom)}<small${l.etat === 'payee' ? ' class="ok"' : ''}>${E[l.etat]}${l.etat === 'payee' ? '' : j}</small></span><span class="n">${euros(l.montant)}</span>`;
    return l.id ? `<button class="l ${l.etat === 'payee' ? 'fait' : ''}" data-regulier="${h(l.id)}">${c}</button>` : `<div class="l ${l.etat === 'payee' ? 'fait' : ''}">${c}</div>`;
  };
  return `<div class="mois"><button data-m="-1" ${nMois ? '' : 'disabled'} aria-label="Mois précédent">‹</button><b>${maj(nomMois(m.mois))}</b><button data-m="1" ${nMois < b.length - 1 ? '' : 'disabled'} aria-label="Mois suivant">›</button></div>
  <div class="somme"><b class="n">${euros(m.reste)}</b><span>${m.paye ? `reste à payer sur ${euros(m.total)}` : 'à prévoir ce mois-ci'}</span></div>
  <div class="barres">${b.map((x, i) => `<button data-aller="${i}" class="${i === nMois ? 'a' : ''}" aria-label="${nomMois(x.mois)} : ${rond(x.total)}"><i style="height:${Math.max(3, x.total / max * 88)}px"></i>${MOIS[+x.mois.slice(5) - 1].charAt(0).toUpperCase()}</button>`).join('')}</div>
  <h2>Détail du mois</h2><div class="liste">${m.lignes.map(ligne).join('') || '<p class="vide">Rien de prévu.</p>'}</div>
  <p><button class="s w" data-ajouter>Ajouter une dépense fixe</button></p>`;
}
function connexion(t) {
  $('#titre').textContent = 'Budget Famille'; $('nav').hidden = $('#actualiser').hidden = $('#reglages').hidden = true;
  vue.innerHTML = `<div class="bloc"><p>${h(t || 'Colle ici le lien personnel que tu as reçu. Tu ne devras le faire qu\'une fois.')}</p><label>Lien personnel<input id="code" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button class="p w" data-connexion>Ouvrir mes factures</button></div>`;
}

/* Code secret : gardé en mémoire seulement, redemandé à l'ouverture et après 5 minutes d'absence */
let premierChoix = null, aChoisir = false;
function verrouiller(i = {}) {
  code = null; etat = null; if (fiche.open) fiche.close();
  if (i.choisir) { aChoisir = true; premierChoix = null; }
  $('#titre').textContent = 'Budget Famille'; $('nav').hidden = $('#actualiser').hidden = $('#reglages').hidden = true;
  const t = i.attendre ? `Trop d'erreurs. Réessaie dans ${i.attendre} minute${i.attendre > 1 ? 's' : ''}.` : i.reste ? `Code incorrect. Encore ${i.reste} essai${i.reste > 1 ? 's' : ''}.`
    : i.different ? 'Les deux codes sont différents. Choisis-en un à 4 chiffres.' : aChoisir ? premierChoix ? 'Tape-le une deuxième fois.' : 'Choisis un code à 4 chiffres. Il te sera demandé à chaque ouverture.' : 'Tape ton code à 4 chiffres.';
  vue.innerHTML = `<div class="code"><p id="aide" role="status">${t}</p><input id="pin" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" aria-labelledby="aide"></div>`;
  $('#pin').focus();
}
function saisirCode(v) {
  if (!aChoisir) { code = v; $('#aide').textContent = 'Ouverture…'; $('#pin').disabled = true; return ouvrirAvecCode({}); }
  if (!premierChoix) { premierChoix = v; return verrouiller(); }
  if (premierChoix !== v) { premierChoix = null; return verrouiller({ different: true }); }
  $('#aide').textContent = 'Ouverture…'; $('#pin').disabled = true; ouvrirAvecCode({ nouveauCode: v });
}
async function ouvrirAvecCode(d) { if (await agir('etat', d)) aChoisir = false; else if (code || d.nouveauCode) verrouiller(); }

/* Fiches */
function ouvrir(titre, corps) {
  fiche.innerHTML = `<form method="dialog"><div class="tete"><strong>${h(titre)}</strong><button class="lien" value="fermer" formnovalidate>Fermer</button></div>${corps}</form>`;
  fiche.showModal();
}
function ficheFacture(id) {
  const f = etat.apayer.find(x => x.id === id); if (!f) return;
  const comm = f.comm && '+++' + f.comm.slice(0, 3) + '/' + f.comm.slice(3, 7) + '/' + f.comm.slice(7) + '+++';
  const copie = (n, v) => v ? `<div class="copie"><span>${n}<br><b>${h(v)}</b></span><button type="button" class="lien" data-copier="${h(v)}">Copier</button></div>` : '';
  ouvrir(f.fournisseur, `${f.double ? '<p class="alerte">Une facture avec la même communication est déjà dans Payé. Vérifie sur le compte avant de payer.</p>' : ''}
  <p style="margin:0 0 8px"><a class="lien" style="padding:0" target="_blank" rel="noopener" href="https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view">Voir la facture</a></p>
  <label>Fournisseur<input name="fournisseur" value="${h(f.fournisseur)}" maxlength="60"></label>
  <div class="duo"><label>Montant (€)<input name="montant" inputmode="decimal" value="${f.montant ? f.montant.toFixed(2).replace('.', ',') : ''}"></label><label>À payer avant le<input type="date" name="echeance" value="${h(f.echeance)}"></label></div>
  <label>Date de la facture<input type="date" name="date" value="${h(f.date)}"></label>
  ${f.iban || comm ? `<div style="margin-bottom:16px">${copie('Compte', f.iban)}${copie('Communication', comm)}</div>` : ''}
  ${choixPayeur(etat.moi)}
  <button type="button" class="p w" data-payer="${h(f.id)}">C'est payé</button>
  <p style="margin:10px 0 0"><button type="button" class="s w" data-corriger="${h(f.id)}">Enregistrer sans payer</button></p>
  <button type="button" class="danger" data-ignorer="${h(f.id)}">Ce n'est pas une facture</button>`);
}
const choixPayeur = qui => `<fieldset><legend>Payé par</legend><div class="choix">${etat.payeurs.map(p => `<label><input type="radio" name="par" value="${h(p)}" ${p === qui ? 'checked' : ''}><span>${h(p)}</span></label>`).join('')}</div></fieldset>`;
function fichePaye(id) {
  const f = etat.paye.find(x => x.id === id); if (!f) return;
  ouvrir(f.fournisseur, `<div class="somme"><b class="n">${euros(f.montant)}</b><span>${f.par ? `Payé par ${h(f.par)}${f.le ? ' le ' + jourCourt(f.le) : ''}<br>` : etat.droits.payeur ? 'Payeur pas encore noté<br>' : ''}Facture du ${jourCourt(f.date)}</span></div>
  <p><a class="lien" style="padding:0" target="_blank" rel="noopener" href="https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view">Voir la facture</a></p>
  ${etat.droits.payeur ? `${choixPayeur(f.par)}<button type="button" class="p w" data-attribuer="${h(f.id)}">Enregistrer le payeur</button>` : ''}
  ${f.annulable ? `<button type="button" class="danger" data-annuler="${h(f.id)}">Remettre à payer</button>` : ''}`);
}
const champsDepense = r => `<label>Nom<input name="nom" maxlength="60" value="${h(r.nom)}"></label><div class="duo"><label>Montant (€)<input name="montant" inputmode="decimal" value="${r.montant ? r.montant.toFixed(2).replace('.', ',') : ''}"></label><label>Jour du mois<input name="jour" inputmode="numeric" placeholder="facultatif" value="${h(r.jour)}"></label></div>`;
function ficheRegulier(id) {
  const r = etat.reguliers.find(x => x.id === id), m = etat.budget[nMois]; if (!r) return;
  const fait = m.lignes.some(l => l.id === id && l.etat === 'payee');
  ouvrir(r.nom, `${champsDepense(r)}<p class="somme" style="margin-top:0"><span>${r.mois.length ? 'Revient en ' + r.mois.map(x => MOIS[x - 1]).join(', ') : 'Revient chaque mois'}${r.fin ? " jusqu'en " + nomMois(r.fin) : ''}</span></p>
  ${r.type === 'budget' ? '' : `${fait ? '' : choixPayeur(r.par || etat.moi)}<button type="button" class="p w" data-cocher="${h(id)}">${fait ? 'Pas encore payé en ' : 'Payé en '}${nomMois(m.mois).split(' ')[0]}</button><p style="margin:10px 0 0"></p>`}
  <button type="button" class="s w" data-modifier="${h(id)}">Enregistrer les changements</button><button type="button" class="danger" data-supprimer="${h(id)}">Retirer du budget</button>`);
}
function ficheReglages() {
  const inter = (n, t, d, v) => `<label class="inter"><span>${t}<small>${d}</small></span><input type="checkbox" role="switch" name="${n}" ${v ? 'checked' : ''}></label>`;
  ouvrir('Réglages', `<p style="margin:0 0 16px;color:var(--doux)">Toi seul vois cet écran.</p>` + etat.reglages.map(r => `<h2>Ce que ${h(r.personne)} peut voir</h2>
  <div>${inter('payeur', 'Qui a payé chaque facture', 'La pastille et le nom sur chaque ligne', r.droits.payeur)}${inter('repartition', 'La répartition entre vous', 'Les totaux et la barre de couleur', r.droits.repartition)}</div>
  <p style="margin:16px 0 0"><button type="button" class="p w" data-regler="${h(r.personne)}">Enregistrer</button></p><button type="button" class="danger" data-effacer="${h(r.personne)}">Effacer le code oublié de ${h(r.personne)}</button>`).join(''));
}
function ficheAjout() {
  ouvrir('Dépense fixe', `${champsDepense({})}<label>Fréquence<select name="freq"><option value="1">Chaque mois</option><option value="3">Tous les 3 mois, à partir de ${nomMois(etat.budget[nMois].mois)}</option><option value="12">Une fois par an, en ${MOIS[+etat.budget[nMois].mois.slice(5) - 1]}</option></select></label><button type="button" class="p w" data-creer>Ajouter au budget</button>`);
}

/* Notifications */
const installee = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function invitation() {
  if (!installee() && /iPhone|iPad/.test(navigator.userAgent)) return "<div class=\"bloc\"><p>Pour avoir l'icône et les notifications : bouton Partager de Safari, puis « Sur l'écran d'accueil ».</p></div>";
  if (!('Notification' in window) || !('PushManager' in window)) return '';
  if (Notification.permission === 'denied') return '<div class="bloc"><p style="margin:0">Notifications bloquées. Pour les activer : Réglages, Notifications, Budget Famille.</p></div>';
  return range.lire('push') === 'oui' && Notification.permission === 'granted' ? '' : '<div class="bloc"><p>Reçois une alerte quand une facture arrive ou doit être payée.</p><button class="p w" data-notif>Activer les notifications</button></div>';
}
async function activerNotifications() {
  try {
    if (await Notification.requestPermission() !== 'granted') return dessiner();
    const sw = await navigator.serviceWorker.ready;
    const c = atob(etat.vapid.replace(/-/g, '+').replace(/_/g, '/')), o = Uint8Array.from(c, x => x.charCodeAt(0));
    const a = await sw.pushManager.getSubscription() || await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: o });
    if (await agir('abonner', { endpoint: a.endpoint })) { range.ecrire('push', 'oui'); dessiner(); }
  } catch (e) { informer("Les notifications n'ont pas pu être activées. Il faut iOS 16.4 ou plus récent."); }
}

/* Gestes */
const champs = () => Object.fromEntries(new FormData(fiche.querySelector('form')));
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) { if (e.target === fiche) fiche.close(); return; }
  const d = b.dataset;
  if (b.id === 'actualiser') agir('etat');
  else if (b.id === 'reglages') ficheReglages();
  else if (d.effacer) agir('effacerCode', { personne: d.effacer }, `${d.effacer} choisira un nouveau code à la prochaine ouverture`);
  else if (d.regler) { const c = champs(); agir('regler', { personne: d.regler, droits: { payeur: 'payeur' in c, repartition: 'repartition' in c } }, 'Réglages enregistrés'); }
  else if (d.o) { onglet = d.o; if (onglet === 'budget') nMois = 0; dessiner(); scrollTo(0, 0); }
  else if (d.facture) ficheFacture(d.facture);
  else if (d.paye) fichePaye(d.paye);
  else if (d.regulier) ficheRegulier(d.regulier);
  else if (d.m) { nMois += +d.m; dessiner(); }
  else if (d.aller) { nMois = +d.aller; dessiner(); }
  else if ('plus' in d) { limite += 40; $('#lignes').innerHTML = lignesPaye(); }
  else if ('ajouter' in d) ficheAjout();
  else if ('notif' in d) activerNotifications();
  else if ('connexion' in d) { const c = lireCode($('#code').value.trim()); if (c) { memoriser(c); ouvrirAvecCode({}); } else informer("Ce lien n'est pas complet. Copie-le en entier."); }
  else if (d.copier) { try { await navigator.clipboard.writeText(d.copier); b.textContent = 'Copié'; } catch (x) { informer('Copie impossible : appuie longuement sur le texte.'); } }
  else if (d.payer) {
    const c = champs(); if (!c.par) return informer('Choisis qui a payé.');
    const f = etat.apayer.find(x => x.id === d.payer), m = v => parseFloat(String(v).replace(/[ €]/g, '').replace(',', '.'));
    if (!(m(c.montant) > 0) || !c.fournisseur.trim()) return informer('Complète le fournisseur et le montant.');
    const change = c.fournisseur !== f.fournisseur || m(c.montant) !== f.montant || (c.echeance || null) !== (f.echeance || null) || (c.date || null) !== (f.date || null);
    if (change) { try { b.disabled = true; b.textContent = 'Enregistrement…'; await appeler('corriger', Object.assign({ id: d.payer }, c)); } catch (x) { b.disabled = false; b.textContent = "C'est payé"; return informer(x.metier ? x.message : 'Pas de connexion. Réessaie.'); } }
    if (!await agir('payer', { id: d.payer, par: c.par }, c.fournisseur + ' : rangée dans Payé')) b.textContent = "C'est payé";
  }
  else if (d.corriger) agir('corriger', Object.assign({ id: d.corriger }, champs()), 'Enregistré');
  else if (d.ignorer) agir('ignorer', { id: d.ignorer }, "Retirée de la liste. Le fichier reste dans le dossier.");
  else if (d.annuler) agir('annuler', { id: d.annuler }, 'Remise à payer');
  else if (d.cocher) agir('cocher', { id: d.cocher, mois: etat.budget[nMois].mois, par: champs().par });
  else if (d.attribuer) { const p = champs().par; if (p) agir('attribuer', { id: d.attribuer, par: p }, 'Enregistré'); else informer('Choisis qui a payé.'); }
  else if (d.periode) { periode = d.periode; dessiner(); }
  else if (d.filtre) { filtre = filtre === d.filtre ? null : d.filtre; limite = 40; dessiner(); }
  else if (d.modifier) agir('modifierDepense', Object.assign({ id: d.modifier }, champs()), 'Enregistré');
  else if (d.supprimer) agir('supprimerDepense', { id: d.supprimer }, 'Retirée du budget');
  else if ('creer' in d) {
    const c = champs(), n = +etat.budget[nMois].mois.slice(5);
    const mois = c.freq === '12' ? [n] : c.freq === '3' ? [0, 3, 6, 9].map(x => (n - 1 + x) % 12 + 1).sort((x, y) => x - y) : [];
    agir('ajouterDepense', { nom: c.nom, montant: c.montant, jour: c.jour, mois }, 'Ajoutée au budget');
  }
});
// La répartition dévoile les payeurs : les deux réglages vont ensemble
document.addEventListener('change', e => {
  const t = e.target; if (t.getAttribute('role') !== 'switch') return;
  const f = t.form; if (t.name === 'payeur' && !t.checked) f.repartition.checked = false; if (t.name === 'repartition' && t.checked) f.payeur.checked = true;
});
document.addEventListener('input', e => {
  if (e.target.id === 'pin') { const v = e.target.value = e.target.value.replace(/\D/g, ''); if (v.length === 4) saisirCode(v); return; }
  if (e.target.id === 'chercher') { recherche = e.target.value; limite = 40; $('#lignes').innerHTML = lignesPaye(); } });
document.addEventListener('submit', e => { if (!e.submitter || e.submitter.value !== 'fermer') e.preventDefault(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('dialog input')) { e.preventDefault(); e.target.blur(); } });
fiche.addEventListener('close', () => { document.body.append($('#info')); if (etat) dessiner(); });
document.addEventListener('visibilitychange', () => { 
  if (document.hidden) { cache = Date.now(); return; }
  if (!cle || !code) return;
  if (cache && Date.now() - cache > 300000) verrouiller(); else if (!fiche.open) agir('etat');
});

/* Démarrage */
const duLien = lireCode(location.hash.slice(1));
if (duLien) memoriser(duLien); else { try { cle = JSON.parse(range.lire('cle') || 'null'); } catch (e) {} }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (cle) ouvrirAvecCode({}); else dessiner();
