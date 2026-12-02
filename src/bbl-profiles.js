// Geldend op 1 december 2026, zie scripts/verify-bbl-source.py voor de tabelcontrole.
const law = 'https://wetten.overheid.nl/BWBR0041297/2026-09-24';
const chapter4 = {
  source: law + '#Hoofdstuk4_Afdeling4.2_Paragraaf4.2.4_Artikel4.26',
  article: 'Bbl art. 4.25–4.27, tabel 4.26', construction: 'new',
  minWidth: 800, minGoing: 185, minTreadDepth: 230, minEnd: 50, minWalkline: 300,
  maxRise: 210, minHeadroom: 2100, maxFlightHeight: 4000, landing: 800, landingArticle: 'Bbl art. 4.27'
};
const chapter3 = {
  source: law + '#Hoofdstuk3_Afdeling3.2_Paragraaf3.2.4_Artikel3.20',
  article: 'Bbl art. 3.19–3.21, tabel 3.20', minWidth: 700, minGoing: 130,
  minWalkline: 200, maxRise: 220, minHeadroom: 1900, landing: 700, landingArticle: 'Bbl art. 3.21'
};

export const ruleProfiles = [
  {...chapter4, id: 'NL_NEW_HOME', label: 'Nederland · nieuwbouw · reguliere woontrap', minGoing: 220, maxRise: 188, minHeadroom: 2300},
  {...chapter4, id: 'NL_NEW_GENERAL', label: 'Nederland · nieuwbouw · reguliere trap andere gebruiksfunctie', flightHeightDependsOnUse: true},
  {...chapter4, id: 'NL_NEW_EGRESS', label: 'Nederland · nieuwbouw · uitsluitend ontvluchten', flightHeightDependsOnUse: true},
  {...chapter3, id: 'NL_EXISTING', construction: 'existing', label: 'Nederland · bestaande bouw · trap op vluchtroute'},
  {...chapter3, id: 'NL_PRIVATE_HOME', construction: 'new', label: 'Nederland · nieuwbouw · woonfunctie voor particulier eigendom · trap op vluchtroute (art. 4.9)',
    article: 'Bbl art. 4.9, art. 3.19–3.21, tabel 3.20'},
  {id: 'NL_RENOVATION', construction: 'renovation', label: 'Nederland · verbouw · rechtens verkregen niveau',
    article: 'Bbl art. 5.4 en 5.5', source: law + '#Hoofdstuk5_Afdeling5.2_Artikel5.4'},
  {id: 'UNSET', label: 'Geen regelprofiel', article: 'Profielinstelling', source: ''}
];
