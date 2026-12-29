'use strict';
const $ = s => document.querySelector(s), vue = $('#vue'), fiche = $('#fiche');
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const TITRES = { apayer: 'À payer', paye: 'Payé', budget: 'Budget', couts: 'Coûts' };
const range = { lire: c => { try { return localStorage.getItem(c); } catch (e) { return null; } }, ecrire: (c, v) => { try { localStorage.setItem(c, v); } catch (e) {} } };
let code = null, cache = 0, cle = null, etat = null, onglet = 'apayer', nMois = 0, limite = 40, occupe = false, recherche = '', periode = 'mois', filtre = null, coutPar = 'fournisseur', coutMois = true, coutDate = null, coutFiltre = '';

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
// Bouton touché : il affiche aussitôt que l'enregistrement est en cours. fond : actualisation en cours, qu'un enregistrement attend
let clique = null, fond = null, attente = false;
const bloquer = v => document.querySelectorAll('dialog button').forEach(b => b.disabled = v);
async function agir(action, d, message, annuler) {
  if (attente || (occupe && (action === 'etat' || !fond))) return false;
  const b = action !== 'etat' && clique && clique.isConnected && clique.closest('dialog') ? clique : null, avant = b && b.innerHTML;
  if (b) { b.classList.add('attend'); b.innerHTML = `<i class="tourne">↻</i> ${/^(Enregistrer|C'est payé|Payé)/.test(b.textContent.trim()) ? 'Enregistrement…' : 'Un instant…'}`; }
  const rendre = () => { if (b) { b.classList.remove('attend'); b.innerHTML = avant; } };
  if (occupe) {
    attente = true; bloquer(true); await fond; attente = false;
    if (!etat || $('#pin')) { rendre(); bloquer(false); return false; }
  }
  const p = envoyer(action, d, message, annuler);
  if (action === 'etat') { fond = p; p.then(() => { if (fond === p) fond = null; }); }
  const ok = await p; rendre(); return ok;
}
async function envoyer(action, d, message, annuler) {
  occupe = true; $('#roue').textContent = '↻'; $('#roue').className = 'tourne';
  bloquer(true);
  try {
    etat = await appeler(action, d); if (d && d.nouveauCode) code = d.nouveauCode; if (etat.sansCode) code = '-';
    if (fiche.open && action !== 'etat') fiche.close();
    if (message) informer(message, annuler);
    pastille(); if (!fiche.open) dessiner();
    return true;
  } catch (e) {
    if (e.message === 'acces') { cle = null; range.ecrire('cle', ''); connexion("Ce lien n'est plus valable. Demande un nouveau lien."); }
    else if (e.message === 'code') verrouiller(e.info);
    else informer(e.metier ? e.message : 'Pas de connexion. Réessaie dans un instant.');
    return false;
  } finally {
    occupe = false; $('#roue').textContent = 'Actualiser'; $('#roue').className = '';
    if (!attente) bloquer(false);
  }
}
let minuterie;
function informer(t, annuler) {
  const i = $('#info'); (fiche.open ? fiche : document.body).append(i);
  i.innerHTML = `<span>${h(t)}</span>${annuler ? `<button data-annuler="${h(annuler)}">Annuler</button>` : ''}`; i.hidden = false;
  clearTimeout(minuterie); minuterie = setTimeout(() => i.hidden = true, annuler ? 8000 : 4500);
}
function pastille() { if (navigator.setAppBadge) (etat.apayer.length ? navigator.setAppBadge(etat.apayer.length) : navigator.clearAppBadge()).catch(() => {}); }

/* Écrans */
function dessiner() {
  if (!cle) return connexion();
  if (!code) return verrouiller();
  $('#titre').textContent = TITRES[onglet]; $('nav').hidden = $('#actualiser').hidden = false; $('#reglages').hidden = !(etat && etat.reglages);
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-selected', b.dataset.o === onglet));
  if (!etat) { vue.innerHTML = '<p class="vide">Chargement de vos factures…</p>'; return; }
  vue.innerHTML = { apayer: vueAPayer, paye: vuePaye, budget: vueBudget, couts: vueCouts }[onglet]();
}
function delai(f) {
  if (!f.echeance) return f.enLecture ? '<small>Lecture en cours, reviens dans 15 minutes</small>' : '<small class="u">Échéance à compléter</small>';
  const j = ecart(f.echeance);
  if (j < 0) return `<small class="u">En retard, échéance le ${jourCourt(f.echeance)}</small>`;
  if (j <= 3) return `<small class="u">${j ? j === 1 ? 'Demain' : 'Dans ' + j + ' jours' : "Aujourd'hui"}</small>`;
  return `<small>Avant le ${jourCourt(f.echeance)}</small>`;
}
function vueAPayer() {
  const l = etat.apayer, u = l.filter(f => !f.copieDe), t = u.reduce((s, f) => s + (f.montant || 0), 0);
  return invitation() + (l.length ? `<div class="somme"><b class="n">${euros(t)}</b><span>${u.length} facture${u.length > 1 ? 's' : ''} en attente${l.length > u.length ? ', sans compter les copies' : ''}</span></div>
  <div class="liste">${l.map(f => `<div class="glisse"><button class="l ${f.copieDe ? 'fait' : ''}" data-facture="${h(f.id)}"><span>${h(f.fournisseur)}${pourQui(f)}${delai(f)}${f.double ? '<small class="u">Peut-être déjà payée</small>' : f.copieDe ? '<small class="u">En double</small>' : ''}</span><span class="n">${euros(f.montant)}</span></button><button class="vite" data-vite="${h(f.id)}">Payé<small>par ${h(etat.moi)}</small></button></div>`).join('')}</div>
  <p class="astuce">Glisse une facture vers la gauche pour la marquer payée.</p>`
    : '<p class="vide">Rien à payer pour le moment.<br>Les nouvelles factures du dossier « A payer » arrivent ici.</p>');
}
const pourQui = x => x.pour && x.pour !== etat.pours[0] ? `<small>Pour ${x.pour === 'Chien' ? 'le chien' : h(x.pour)}</small>` : '';
const nomDepense = x => x.cat; // le lieu se lit en petit, il ne remplace jamais la catégorie
const PASTILLE = ['M', 'Ma', 'C'];
const pastilleDe = p => { const i = etat.payeurs.indexOf(p); return `<span class="r ${i < 0 ? 'cx' : 'c' + i}" aria-hidden="true">${i < 0 ? '?' : PASTILLE[i]}</span>`; };
const debutPeriode = () => etat.aujourdhui.slice(0, periode === 'mois' ? 7 : 4);
function quiAPaye() {
  const an = etat.aujourdhui.slice(0, 4), debut = debutPeriode(), s = {};
  const ajouter = (p, v) => { s[p || ''] = (s[p || ''] || 0) + (v || 0); };
  etat.paye.forEach(f => { if (!f.copie && (f.le || f.date || '').startsWith(debut)) ajouter(f.par, f.montant); });
  etat.depenses.forEach(x => { if (x.date.startsWith(debut)) ajouter(x.par, x.montant); });
  (etat.coches || []).forEach(c => { if (c.mois.startsWith(debut)) ajouter(c.par, c.montant); });
  const total = Object.values(s).reduce((a, b) => a + b, 0), l = etat.payeurs.concat(s[''] ? [''] : []);
  const c = p => p ? 'c' + etat.payeurs.indexOf(p) : 'cx';
  return `<div class="bascule"><button data-periode="mois" aria-pressed="${periode === 'mois'}">Ce mois-ci</button><button data-periode="annee" aria-pressed="${periode === 'annee'}">${an}</button></div>
  <div class="qui"><p class="tot"><b class="n">${euros(total)}</b>payés ${periode === 'mois' ? 'en ' + nomMois(debut) : 'en ' + an}</p>
  ${total ? `<div class="part" aria-hidden="true">${l.filter(p => s[p]).map(p => `<i class="${c(p)}" style="flex:${s[p]}"></i>`).join('')}</div>` : ''}
  ${l.map(p => `<button class="pers" data-filtre="${h(p || '?')}" aria-pressed="${filtre === (p || '?')}">${pastilleDe(p)}<span>${h(p || 'Pas encore noté')}</span><span class="n">${euros(s[p] || 0)}</span><small>${total ? Math.round((s[p] || 0) / total * 100) : 0} %</small></button>`).join('')}</div>`;
}
const lignesPaye = () => {
  const q = recherche.toLowerCase(), tout = etat.paye.concat(etat.depenses.map(x => ({ dep: true, id: x.id, fournisseur: nomDepense(x), lieu: x.lieu, montant: x.montant, date: x.date, par: x.par, pour: x.pour, note: x.note })))
    .concat((etat.coches || []).map(c => ({ fixe: true, fournisseur: c.nom, montant: c.montant, date: c.mois + '-01', par: c.par, pour: c.pour || etat.pours[0] })))
    .sort((a, b) => (b.le || b.date || '').localeCompare(a.le || a.date || ''));
  const l = tout.filter(f => (f.fournisseur + ' ' + (f.lieu || '') + ' ' + euros(f.montant) + ' ' + (f.par || '') + ' ' + f.pour + ' ' + (f.note || '')).toLowerCase().includes(q) && (!filtre || !etat.droits.repartition || ((f.par || '?') === filtre && !f.copie && (f.le || f.date || '').startsWith(debutPeriode()))));
  return (l.length ? '<div class="liste">' + l.slice(0, limite).map(f => f.fixe ? `<div class="l">${etat.droits.repartition ? pastilleDe(f.par) : ''}<span>${h(f.fournisseur)}<small>${maj(nomMois(f.date.slice(0, 7)))}</small></span><span class="n">${euros(f.montant)}</span></div>` : `<button class="l" ${f.dep ? 'data-depense' : 'data-paye'}="${h(f.id)}">${etat.droits.payeur ? pastilleDe(f.par) : ''}<span>${h(f.fournisseur)}${f.dep ? `<small>${f.lieu ? h(f.lieu) + ', le' : 'Le'} ${jourCourt(f.date)}</small>` : f.le ? `<small>${f.par ? h(f.par) + ', le' : 'Payé le'} ${jourCourt(f.le)}</small>` : `<small>${f.copie ? 'Copie en double' : 'Facture du ' + jourCourt(f.date)}</small>`}${pourQui(f)}${f.note ? `<small class="note">${h(f.note)}</small>` : ''}</span><span class="n">${euros(f.montant)}</span></button>`).join('') + '</div>' : '<p class="vide">Rien trouvé.</p>')
    + (l.length > limite ? '<p><button class="s w" data-plus>Voir les suivantes</button></p>' : '');
};
function vuePaye() { return (etat.droits.repartition ? quiAPaye() : '<p style="margin:4px"></p>') + `<h2>${filtre && etat.droits.repartition ? (filtre === '?' ? 'Payeur pas encore noté' : 'Payé par ' + h(filtre)) + (periode === 'mois' ? ' en ' + nomMois(debutPeriode()) : ' en ' + debutPeriode()) : 'Tous les paiements'}</h2><input type="search" id="chercher" placeholder="Chercher un fournisseur, un prénom…" aria-label="Chercher dans les paiements" value="${h(recherche)}" style="margin:0 0 14px"><div id="lignes">${lignesPaye()}</div>`; }
// nMois : 0 = ce mois-ci, négatif = mois passés
const moisBudget = () => nMois < 0 ? etat.passe[etat.passe.length + nMois] : etat.budget[nMois];
function vueBudget() {
  const np = (etat.passe || []).length; if (nMois < -np) nMois = 0;
  const an = nMois < 0 && etat.passe[np + nMois].mois.slice(0, 4), dernier = etat.budget.length - 1;
  // Barres : les 12 mois à venir, ou l'année du mois passé affiché
  const b = (an ? etat.passe.concat(etat.budget).map((x, i) => [x, i - np]).filter(x => x[0].mois.startsWith(an)) : etat.budget.map((x, i) => [x, i]));
  const m = moisBudget(), max = Math.max(...b.map(x => x[0].total), 1);
  const E = { payee: 'Payé', recue: 'Facture reçue', prevue: 'Prévu', fixe: 'Dépense fixe', budget: 'Budget du mois', depenses: 'Déjà dépensé' };
  const ligne = l => {
    if (l.annuel) {
      const reste = l.annuel - l.regleAn;
      return `<button class="l" data-regulier="${h(l.id)}"><span class="env" style="flex:1"><span><span>${h(l.nom)}</span><span class="n">${euros(l.montant)}</span></span><span class="jauge"><i class="${reste < 0 ? 'trop' : ''}" style="width:${Math.min(100, l.regleAn / l.annuel * 100)}%"></i></span><small class="${reste < 0 ? 'u' : ''}">${reste < 0 ? `${l.an} : dépassé de ${euros(-reste)}` : `${l.an} : ${euros(l.regleAn)} dépensés sur ${rond(l.annuel)}`}</small></span></button>`;
    }
    if (l.etat === 'budget' && l.cat) {
      const reste = l.prevu - l.regle;
      return `<button class="l" data-regulier="${h(l.id)}"><span class="env" style="flex:1"><span><span>${h(l.nom)}</span><span class="n">${euros(l.prevu)}</span></span><span class="jauge"><i class="${reste < 0 ? 'trop' : ''}" style="width:${Math.min(100, l.regle / l.prevu * 100)}%"></i></span><small class="${reste < 0 ? 'u' : ''}">${reste < 0 ? `Dépassé de ${euros(-reste)}` : `${euros(l.regle)} dépensés, reste ${euros(reste)}`}</small></span></button>`;
    }
    const j = l.jour ? ', le ' + parseInt(l.jour.slice(8), 10) : '';
    const c = `<span>${h(l.nom)}<small${l.etat === 'payee' ? ' class="ok"' : ''}>${E[l.etat]}${l.etat === 'payee' ? '' : j}</small></span><span class="n">${euros(l.montant)}</span>`;
    return l.id ? `<button class="l ${l.etat === 'payee' ? 'fait' : ''}" data-regulier="${h(l.id)}">${c}</button>` : `<div class="l ${l.etat === 'payee' ? 'fait' : ''}">${c}</div>`;
  };
  return `<div class="mois"><button data-m="-1" ${nMois > -np ? '' : 'disabled'} aria-label="Mois précédent">‹</button><b>${maj(nomMois(m.mois))}</b><button data-m="1" ${nMois < dernier ? '' : 'disabled'} aria-label="Mois suivant">›</button></div>
  <div class="somme"><b class="n">${euros(an && !m.reste ? m.total : m.reste)}</b><span>${an && !m.reste ? 'tout est payé' : m.paye ? `reste à payer sur ${euros(m.total)}` : 'à prévoir ce mois-ci'}</span></div>
  <div class="barres">${b.map(([x, i]) => `<button data-aller="${i}" class="${i === nMois ? 'a' : ''}" aria-label="${nomMois(x.mois)} : ${rond(x.total)}"><i style="height:${Math.max(3, x.total / max * 88)}px"></i>${MOIS[+x.mois.slice(5) - 1].charAt(0).toUpperCase()}</button>`).join('')}</div>
  <p class="moyenne">En moyenne <b class="n">${rond(b.reduce((t, x) => t + x[0].total, 0) / b.length)}</b> par mois${b.length > 1 ? `, ${an ? 'en ' + an : `de ${nomMois(b[0][0].mois)} à ${nomMois(b[b.length - 1][0].mois)}`}` : ''}</p>
  <h2>Détail du mois</h2><div class="liste">${m.lignes.map(ligne).join('') || '<p class="vide">Rien de prévu.</p>'}</div>
  ${an ? '<p><button class="s w" data-aller="0">Revenir à ce mois-ci</button></p>' : '<p><button class="s w" data-ajouter>Ajouter une dépense fixe</button></p><p><button class="s w" data-enveloppe>Ajouter une enveloppe</button></p>'}`;
}

/* Coûts : factures (à leur date), dépenses du jour et dépenses fixes cochées payées */
function toutesDepenses() {
  return etat.paye.filter(f => !f.copie && f.date && f.montant).flatMap(f => f.detail ? f.detail.map(x => ({ date: f.date, nom: x.nom + ' (' + f.fournisseur + ')', qui: x.qui, pour: x.pour, montant: x.montant }))
    : [{ date: f.date, nom: f.fournisseur, pour: f.pour, montant: f.montant }])
    .concat(etat.depenses.map(x => ({ date: x.date, nom: nomDepense(x), lieu: x.lieu, pour: x.pour, montant: x.montant })))
    .concat((etat.coches || []).filter(c => !c.horsCout).map(c => ({ date: c.mois + '-01', mois: true, nom: c.nom, pour: c.pour || etat.pours[0], montant: c.montant })));
}
const moisDecale = (m, n) => { const t = +m.slice(0, 4) * 12 + +m.slice(5) - 1 + n; return Math.floor(t / 12) + '-' + String(t % 12 + 1).padStart(2, '0'); };
const cleCout = x => coutPar === 'pour' ? x.pour : x.nom;
function listeCouts() {
  const s = {}, q = coutFiltre.toLowerCase();
  toutesDepenses().filter(x => x.date.startsWith(coutDate) && (cleCout(x) + ' ' + (x.lieu || '')).toLowerCase().includes(q)).forEach(x => { s[cleCout(x)] = (s[cleCout(x)] || 0) + x.montant; });
  const l = Object.entries(s).sort((a, b) => b[1] - a[1]), t = l.reduce((a, x) => a + x[1], 0), max = l.length ? l[0][1] : 1;
  return `<div class="somme"><b class="n">${euros(t)}</b><span>${coutMois ? 'en ' + nomMois(coutDate) : 'en ' + coutDate}${q ? ', pour cette recherche' : ''}</span></div>
  ${l.length ? `<div class="liste">${l.map(([n, v]) => `<button class="l" data-cout="${h(n)}"><span class="env" style="flex:1"><span><span>${h(n)}</span><span class="n">${euros(v)}</span></span><span class="jauge"><i style="width:${Math.max(1, v / max * 100)}%"></i></span></span></button>`).join('')}</div>` : '<p class="vide">Aucun paiement sur cette période.</p>'}
  <p class="astuce">Touche une ligne pour voir l'année mois par mois. Les factures comptent à leur date.</p>`;
}
function vueCouts() {
  const auj = etat.aujourdhui.slice(0, coutMois ? 7 : 4);
  if (!coutDate || coutDate.length !== auj.length) coutDate = auj;
  const b = (c, v, t, a) => `<button data-${c}="${v}" aria-pressed="${a}">${t}</button>`;
  return `<div class="bascule">${b('par', 'fournisseur', 'Par poste', coutPar === 'fournisseur')}${b('par', 'pour', 'Pour qui', coutPar === 'pour')}</div>
  <div class="bascule">${b('duree', 'mois', 'Par mois', coutMois)}${b('duree', 'an', 'Par an', !coutMois)}</div>
  <div class="mois"><button data-recule="-1" aria-label="Période précédente">‹</button><b>${coutMois ? maj(nomMois(coutDate)) : coutDate}</b><button data-recule="1" ${coutDate >= auj ? 'disabled' : ''} aria-label="Période suivante">›</button></div>
  ${coutPar === 'fournisseur' ? `<input type="search" id="filtrer" placeholder="Filtrer un poste ou un commerce" aria-label="Filtrer un poste ou un commerce" value="${h(coutFiltre)}" style="margin:8px 0 4px">` : ''}<div id="couts">${listeCouts()}</div>`;
}
// Quand la facture cite les personnes : le total de chacune sur l'année
function parPersonne(l) {
  const s = {}; l.forEach(x => { if (x.qui) s[x.qui] = (s[x.qui] || 0) + x.montant; });
  const g = Object.entries(s).sort((a, b) => b[1] - a[1]);
  return coutPar === 'fournisseur' && g.length > 1 ? `<h2>Par personne</h2><div class="liste">${g.map(([q, v]) => `<div class="l"><span>${h(q)}</span><span class="n">${euros(v)}</span></div>`).join('')}</div>` : '';
}
// Dépenses notées avec un lieu : le total de chaque commerce sur l'année
function parLieu(l) {
  const s = {}; l.forEach(x => { if (x.lieu) s[x.lieu] = (s[x.lieu] || 0) + x.montant; });
  const g = Object.entries(s).sort((a, b) => b[1] - a[1]);
  return coutPar === 'fournisseur' && g.length ? `<h2>Par commerce</h2><div class="liste">${g.map(([q, v]) => `<div class="l"><span>${h(q)}</span><span class="n">${euros(v)}</span></div>`).join('')}</div>` : '';
}
const blocDetail = f => f.detail ? `<h2>Détail de la facture</h2><div class="liste" style="margin-bottom:18px">${f.detail.map(x => `<div class="l"><span>${h(x.nom)}<small>${h(x.qui)}</small></span><span class="n">${euros(x.montant)}</span></div>`).join('')}</div>` : '';
function ficheCout(n) {
  const an = coutDate.slice(0, 4), l = toutesDepenses().filter(x => cleCout(x) === n && x.date.startsWith(an)).sort((a, b) => b.date.localeCompare(a.date));
  const m = MOIS.map((x, i) => l.filter(y => +y.date.slice(5, 7) === i + 1).reduce((s, y) => s + y.montant, 0)), t = m.reduce((a, b) => a + b, 0), max = Math.max(...m, 1);
  const nb = an === etat.aujourdhui.slice(0, 4) ? +etat.aujourdhui.slice(5, 7) : 12;
  ouvrir(n, `<div class="somme"><b class="n">${euros(t)}</b><span>en ${an}, soit ${euros(t / nb)} par mois en moyenne</span></div>
  <div class="barres p12" role="img" aria-label="${m.map((v, i) => MOIS[i] + ' ' + rond(v)).join(', ')}">${m.map((v, i) => `<div><i style="height:${v ? Math.max(3, v / max * 84) : 0}px"></i>${MOIS[i].charAt(0).toUpperCase()}</div>`).join('')}</div>
  ${parPersonne(l)}${parLieu(l)}<h2>Détail</h2><div class="liste">${l.map(x => `<div class="l"><span>${x.mois ? maj(nomMois(x.date.slice(0, 7))) : jourCourt(x.date)}${coutPar === 'pour' ? `<small>${h(x.nom)}${x.lieu ? ', ' + h(x.lieu) : ''}${x.qui && x.qui !== n ? ', ' + h(x.qui) : ''}</small>` : x.qui ? `<small>${h(x.qui)}</small>` : (x.lieu ? `<small>${h(x.lieu)}</small>` : '') + pourQui(x)}</span><span class="n">${euros(x.montant)}</span></div>`).join('')}</div>`);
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
async function ouvrirAvecCode(d) { if (await agir('etat', d)) aChoisir = false; else if (code || d.nouveauCode) verrouiller();
  else if (cle && !$('#pin')) vue.innerHTML = '<p class="vide">Pas de connexion.</p><p><button class="s w" data-reessayer>Réessayer</button></p>'; }

/* Fiches */
function ouvrir(titre, corps) {
  fiche.innerHTML = `<form method="dialog"><div class="tete"><strong>${h(titre)}</strong><button class="lien" value="fermer" formnovalidate>Fermer</button></div>${corps}</form>`;
  fiche.showModal();
}
function ficheFacture(id) {
  const f = etat.apayer.find(x => x.id === id); if (!f) return;
  const comm = f.comm && '+++' + f.comm.slice(0, 3) + '/' + f.comm.slice(3, 7) + '/' + f.comm.slice(7) + '+++';
  const copie = (n, v) => v ? `<div class="copie"><span>${n}<br><b>${h(v)}</b></span><button type="button" class="lien" data-copier="${h(v)}">Copier</button></div>` : '';
  ouvrir(f.fournisseur, `${f.double || f.copieDe ? `<p class="alerte">${f.double ? 'La même facture semble déjà rangée dans Payé. Vérifie sur le compte avant de payer.' : 'Cette facture est déjà dans la liste. Elle n\'est comptée qu\'une fois dans le total.'}</p><p style="margin:0 0 14px"><button type="button" class="s w" data-copie="${h(f.id)}">Retirer la copie</button></p>` : ''}
  <p style="margin:0 0 8px"><a class="lien" style="padding:0" target="_blank" rel="noopener" href="https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view">Voir la facture</a></p>
  <label>Fournisseur<input name="fournisseur" value="${h(f.fournisseur)}" maxlength="60"></label>
  <div class="duo"><label>Montant (€)<input name="montant" inputmode="decimal" value="${f.montant ? f.montant.toFixed(2).replace('.', ',') : ''}"></label><label>À payer avant le<input type="date" name="echeance" value="${h(f.echeance)}"></label></div>
  <label>Date de la facture<input type="date" name="date" value="${h(f.date)}"></label>
  ${f.iban || comm ? `<div style="margin-bottom:16px">${copie('Compte', f.iban)}${copie('Communication', comm)}</div>` : ''}
  ${puces('Pour qui', 'pour', etat.pours, f.pour)}${choixPayeur(etat.moi)}
  <button type="button" class="p w" data-payer="${h(f.id)}">C'est payé</button>
  <p style="margin:10px 0 0"><button type="button" class="s w" data-corriger="${h(f.id)}">Enregistrer sans payer</button></p>
  ${blocDetail(f)}<button type="button" class="danger" data-ignorer="${h(f.id)}">Ce n'est pas une facture</button>`);
}
const puces = (t, n, l, v) => `<fieldset><legend>${t}</legend><div class="puces">${l.map(x => `<label><input type="radio" name="${n}" value="${h(x)}" ${x === v ? 'checked' : ''}><span>${h(x)}</span></label>`).join('')}</div></fieldset>`;
const menu = (t, n, l, v) => `<label>${t}<select name="${n}">${v ? '' : '<option value="" selected>Choisir…</option>'}${l.map(x => `<option ${x === v ? 'selected' : ''}>${h(x)}</option>`).join('')}</select></label>`;
const choixPayeur = qui => `<fieldset><legend>Payé par</legend><div class="choix">${etat.payeurs.map(p => `<label><input type="radio" name="par" value="${h(p)}" ${p === qui ? 'checked' : ''}><span>${h(p)}</span></label>`).join('')}</div></fieldset>`;
function fichePaye(id) {
  const f = etat.paye.find(x => x.id === id); if (!f) return;
  ouvrir(f.fournisseur, `<div class="somme"><b class="n">${euros(f.montant)}</b><span>${f.par ? `Payé par ${h(f.par)}${f.le ? ' le ' + jourCourt(f.le) : ''}<br>` : etat.droits.payeur ? 'Payeur pas encore noté<br>' : ''}Facture du ${jourCourt(f.date)}</span></div>
  <p><a class="lien" style="padding:0" target="_blank" rel="noopener" href="https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view">Voir la facture</a></p>
  ${blocDetail(f)}  ${f.montant ? '' : '<label>Montant (€)<input name="montant" inputmode="decimal"></label>'}${puces('Pour qui', 'pour', etat.pours, f.pour)}${etat.droits.payeur ? choixPayeur(f.par) : ''}<button type="button" class="p w" data-completer="${h(f.id)}">Enregistrer</button>
  ${f.annulable ? `<button type="button" class="danger" data-annuler="${h(f.id)}">Remettre à payer</button>` : ''}`);
}
function ficheDepense(id) {
  const x = id ? etat.depenses.find(y => y.id === id) : { par: etat.moi, pour: etat.pours[0], date: etat.aujourdhui }; if (!x) return;
  ouvrir(id ? nomDepense(x) : 'Nouvelle dépense', `<label>Montant (€)<input class="gros" name="montant" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${x.montant ? x.montant.toFixed(2).replace('.', ',') : ''}"></label>
  ${menu('Catégorie', 'cat', etat.categories, x.cat)}${puces('Pour qui', 'pour', etat.pours, x.pour)}${id && !etat.droits.payeur ? '' : choixPayeur(x.par)}
  <div class="duo"><label>Où ?<input name="lieu" maxlength="40" placeholder="facultatif" value="${h(x.lieu)}"></label><label>Date<input type="date" name="date" max="${etat.aujourdhui}" value="${h(x.date)}"></label></div>
  ${etat.notes ? `<label>Note<input name="note" maxlength="140" autocomplete="off" placeholder="facultatif" value="${h(x.note)}"></label>` : ''}
  <button type="button" class="p w" data-noter="${h(id || '')}" data-jeton="${Date.now().toString(36) + Math.random().toString(36).slice(2, 8)}">Enregistrer</button>${id ? `<button type="button" class="danger" data-oter="${h(id)}">Effacer cette dépense</button>` : ''}`);
  if (!id) fiche.querySelector('.gros').focus();
}
function ficheEnveloppe() {
  const prises = etat.budget.flatMap(m => m.lignes).filter(l => l.etat === 'budget').map(l => l.cat), l = etat.categories.filter(c => !prises.includes(c));
  ouvrir('Enveloppe', `<p style="margin:0 0 14px;color:var(--doux)">Les dépenses notées avec « + » en sont déduites.</p>${menu('Catégorie', 'cat', l, l[0])}${etat.annuel ? '<label>Montant (€)<input name="montant" inputmode="decimal"></label><label>Fréquence<select name="freq"><option value="1">Par mois</option><option value="12">Par an</option></select></label>' : '<label>Montant par mois (€)<input name="montant" inputmode="decimal"></label>'}<button type="button" class="p w" data-creerenv>Ajouter au budget</button>`);
}
const champsDepense = r => `<label>Nom<input name="nom" maxlength="60" value="${h(r.nom)}"></label><div class="duo"><label>Montant (€)<input name="montant" inputmode="decimal" value="${r.montant ? r.montant.toFixed(2).replace('.', ',') : ''}"></label><label>Jour du mois<input name="jour" inputmode="numeric" placeholder="facultatif" value="${h(r.jour)}"></label></div>`;
function ficheRegulier(id) {
  const r = etat.reguliers.find(x => x.id === id), m = moisBudget(); if (!r) return;
  const fait = m.lignes.some(l => l.id === id && l.etat === 'payee');
  ouvrir(r.nom, `${r.type === 'budget' ? `<input type="hidden" name="nom" value="${h(r.nom)}"><label>Montant par ${r.annuel ? 'an' : 'mois'} (€)<input name="montant" inputmode="decimal" value="${r.montant.toFixed(2).replace('.', ',')}"></label>` : champsDepense(r)}<p class="somme" style="margin-top:0"><span>${r.annuel ? 'Réparti sur les mois restants de l\'année' : r.mois.length ? 'Revient en ' + r.mois.map(x => MOIS[x - 1]).join(', ') : 'Revient chaque mois'}${r.fin ? " jusqu'en " + nomMois(r.fin) : ''}</span></p>
  ${r.type === 'budget' ? '' : `${fait ? '' : choixPayeur(r.par || etat.moi)}<button type="button" class="p w" data-cocher="${h(id)}">${fait ? 'Pas encore payé en ' : 'Payé en '}${nomMois(m.mois).split(' ')[0]}</button><p style="margin:10px 0 0"></p>`}
  <button type="button" class="s w" data-modifier="${h(id)}">Enregistrer les changements</button><button type="button" class="danger" data-supprimer="${h(id)}">Retirer du budget</button>`);
}
function ficheReglages() {
  const inter = (n, t, d, v) => `<label class="inter"><span>${t}<small>${d}</small></span><input type="checkbox" role="switch" name="${n}" ${v ? 'checked' : ''}></label>`;
  ouvrir('Réglages', `<p style="margin:0 0 16px;color:var(--doux)">Toi seul vois cet écran.</p>` + etat.reglages.map(r => `<h2>Ce que ${h(r.personne)} peut voir</h2>
  <div>${inter('payeur', 'Qui a payé chaque facture', 'La pastille et le nom sur chaque ligne', r.droits.payeur)}${inter('repartition', 'La répartition entre vous', 'Les totaux et la barre de couleur', r.droits.repartition)}</div>
  <p style="margin:16px 0 0"><button type="button" class="p w" data-regler="${h(r.personne)}">Enregistrer</button></p><button type="button" class="danger" data-effacer="${h(r.personne)}">Effacer le code oublié de ${h(r.personne)}</button>`).join('') + (etat.codes ? `<h2>Code à l'ouverture</h2><div>${etat.codes.map((c, i) => inter('code' + i, 'Demander le code à ' + h(c.personne), "À chaque ouverture et après 5 minutes d'absence", c.demander)).join('')}</div>
  <p class="astuce">Sans code, toute personne qui tient le téléphone déverrouillé, ou qui a le lien personnel, peut voir et modifier vos finances.</p><p style="margin:12px 0 0"><button type="button" class="p w" data-codes>Enregistrer le choix du code</button></p>` : ''));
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
  const d = b.dataset; clique = b;
  if (b.id === 'actualiser') agir('etat');
  else if ('reessayer' in d) ouvrirAvecCode({});
  else if (b.id === 'plus') { if (etat) ficheDepense(); }
  else if (d.vite) {
    const f = etat.apayer.find(x => x.id === d.vite);
    if (!f.montant || f.double || f.copieDe) { ficheFacture(d.vite); if (!f.montant) informer('Complète le montant avant de valider.'); }
    else { b.textContent = '…'; if (!await agir('payer', { id: d.vite, par: etat.moi }, `${f.fournisseur} : payé par ${etat.moi}`, d.vite)) dessiner(); }
  }
  else if (d.copie) { if (b.dataset.sur) agir('retirerCopie', { id: d.copie }, 'Copie mise à la corbeille de Drive'); else { b.dataset.sur = 1; b.textContent = 'Toucher encore pour confirmer'; } }
  else if (d.completer) agir('completer', Object.assign({ id: d.completer }, champs()), 'Enregistré');
  else if (d.depense) ficheDepense(d.depense);
  else if ('noter' in d) { const c = champs(); if (!c.montant) return informer('Indique un montant.'); if (!c.cat) return informer('Choisis une catégorie.'); agir('noterDepense', Object.assign({ id: d.noter, jeton: d.jeton }, c), 'Dépense enregistrée'); }
  else if (d.oter) { if (b.dataset.sur) agir('effacerDepense', { id: d.oter }, 'Dépense effacée'); else { b.dataset.sur = 1; b.textContent = 'Toucher encore pour effacer'; } }
  else if ('enveloppe' in d) ficheEnveloppe();
  else if ('creerenv' in d) { const c = champs(); agir('ajouterDepense', { cat: c.cat, montant: c.montant, annuel: c.freq === '12' }, 'Enveloppe ajoutée'); }
  else if (d.par) { coutPar = d.par; coutFiltre = ''; dessiner(); }
  else if (d.duree) { const m = d.duree === 'mois'; if (m !== coutMois) { coutMois = m; coutDate = m ? (coutDate === etat.aujourdhui.slice(0, 4) ? etat.aujourdhui.slice(0, 7) : coutDate + '-12') : coutDate.slice(0, 4); } dessiner(); }
  else if (d.recule) { coutDate = coutMois ? moisDecale(coutDate, +d.recule) : String(+coutDate + +d.recule); dessiner(); }
  else if (d.cout) ficheCout(d.cout);
  else if (b.id === 'reglages') ficheReglages();
  else if (d.effacer) agir('effacerCode', { personne: d.effacer }, `${d.effacer} choisira un nouveau code à la prochaine ouverture`);
  else if ('codes' in d) { const c = champs(); agir('reglerCodes', { codes: Object.fromEntries(etat.codes.map((x, i) => [x.personne, 'code' + i in c])) }, 'Choix du code enregistré'); }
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
    const change = c.fournisseur !== f.fournisseur || m(c.montant) !== f.montant || (c.echeance || null) !== (f.echeance || null) || (c.date || null) !== (f.date || null) || c.pour !== f.pour;
    if (change) { try { b.disabled = true; b.textContent = 'Enregistrement…'; await appeler('corriger', Object.assign({ id: d.payer }, c)); b.disabled = false; b.textContent = "C'est payé"; } catch (x) { b.disabled = false; b.textContent = "C'est payé"; return informer(x.metier ? x.message : 'Pas de connexion. Réessaie.'); } }
    if (!await agir('payer', { id: d.payer, par: c.par }, c.fournisseur + ' : rangée dans Payé', d.payer)) b.textContent = "C'est payé";
  }
  else if (d.corriger) agir('corriger', Object.assign({ id: d.corriger }, champs()), 'Enregistré');
  else if (d.ignorer) agir('ignorer', { id: d.ignorer }, "Retirée de la liste. Le fichier reste dans le dossier.");
  else if (d.annuler) agir('annuler', { id: d.annuler }, 'Remise à payer');
  else if (d.cocher) agir('cocher', { id: d.cocher, mois: moisBudget().mois, par: champs().par });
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
  if (e.target.id === 'filtrer') { coutFiltre = e.target.value; $('#couts').innerHTML = listeCouts(); return; }
  if (e.target.id === 'chercher') { recherche = e.target.value; limite = 40; $('#lignes').innerHTML = lignesPaye(); } });
document.addEventListener('submit', e => { if (!e.submitter || e.submitter.value !== 'fermer') e.preventDefault(); });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('dialog input')) { e.preventDefault(); e.target.blur(); } });
fiche.addEventListener('close', () => { document.body.append($('#info')); if (etat) dessiner(); });
document.addEventListener('visibilitychange', () => { 
  if (document.hidden) { cache = Date.now(); return; }
  if (!cle || !code) return;
  if (cache && Date.now() - cache > 300000 && !(etat && etat.sansCode)) verrouiller(); else if (!fiche.open) agir('etat');
});

/* Démarrage */
const duLien = lireCode(location.hash.slice(1));
if (duLien) memoriser(duLien); else { try { cle = JSON.parse(range.lire('cle') || 'null'); } catch (e) {} }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (cle) ouvrirAvecCode({}); else dessiner();
