// eThekwini street renamings (2007-2008, confirmed by council in 2012), new -> old.
// Used only where the OSM way has no old_name tag of its own (OSM old_name
// always wins). Sources, checked Dec 2026:
//   https://www.drivesouthafrica.com/blog/new-durban-street-names (full list,
//     from the eThekwini Municipality site)
//   https://visitdurban.travel/storage/Destination%20Durban%20Visitor%20Guide%202025%20web.pdf
//   https://iol.co.za/news/south-africa/2008-05-15-durban-street-renaming-proposals
// Matching is on the full new name (case, dots and 'Doctor'/'Dr' ignored), so a
// 'Solomon Mahlangu Road' elsewhere does not pick up Edwin Swales VC Drive.
// `box` [minLon, minLat, maxLon, maxLat] limits a name that is reused in another
// part of the city (King Dinuzulu Road also exists in Umlazi).
export const RENAMED_STREETS = [
  { n: 'Adelaide Tambo Drive', o: 'Kensington Drive' },
  { n: 'Alan Paton Road', o: 'McDonald Road' },
  { n: 'Albert Dlomo Road', o: 'Willowvale Road' },
  { n: 'Andrew Zondo Road', o: 'Kingsway' },
  { n: 'Anton Lembede Street', o: 'Smith Street' },
  { n: 'Archie Gumede Place', o: 'Old Fort Place' },
  { n: 'Basil February Road', o: 'Duranta Road' },
  { n: 'Bertha Mkhize Street', o: 'Victoria Street' },
  { n: 'Bram Fischer Road', o: 'Ordnance Road' },
  { n: 'Charlotte Maxeke Street', o: 'Beatrice Street' },
  { n: 'Che Guevara Road', o: 'Moore Road' },
  { n: 'Chris Hani Road', o: 'North Coast Road' },
  { n: 'Chris Ntuli Road', o: 'Old Dutch Road' },
  { n: 'Curnick Ndlovu Highway', o: 'KwaMashu Highway' },
  { n: 'David Webster Street', o: 'Leopold Street' },
  { n: 'Denis Hurley Street', o: 'Queen Street' },
  { n: 'Dorothy Nyembe Street', o: 'Gardiner Street' },
  { n: 'Dr AB Xuma Street', o: 'Commercial Road' },
  { n: 'Dr Goonam Street', o: 'Prince Edward Street' },
  { n: 'Dr Hoosen Haffejee Road', o: 'Gray Park Road' },
  { n: 'Dr Langalibalele Dube Street', o: 'Winder Street' },
  { n: 'Dr Pixley KaSeme Street', o: 'West Street' },
  { n: 'Dr Yusuf Dadoo Street', o: 'Grey Street' },
  { n: 'Dullah Omar Grove', o: 'Masonic Grove' },
  { n: 'Esther Roberts Road', o: 'Frere Road' },
  { n: 'Felix Dlamini Road', o: 'Brickfield Road' },
  { n: 'Florence Nzama Street', o: 'Prince Alfred Street' },
  { n: 'George Sewpersadh Street', o: 'Moss Street' },
  { n: 'Gladys Manzi Road', o: 'Mitchell Road' },
  { n: 'Gladys Mazibuko Road', o: 'Marriott Road' },
  { n: 'Griffiths Mxenge Highway', o: 'Mangosuthu Highway' },
  { n: 'Harry Gwala Road', o: 'Booth Road' },
  { n: 'Helen Joseph Road', o: 'Davenport Road' },
  { n: 'Henry Pennington Road', o: 'Richmond Road' },
  { n: 'Ingcuce Road', o: 'Albert Street' },
  { n: 'Isaiah Ntshangase Road', o: 'Walter Gilbert Road' },
  { n: 'Ismail C Meer Street', o: 'Lorne Street' },
  { n: 'J B Marks Road', o: 'Chelmsford Road' },
  { n: 'J N Singh Street', o: 'Baker Street' },
  { n: 'Joe Slovo Street', o: 'Field Street' },
  { n: 'Johannes Nkosi Street', o: 'Alice Street' },
  { n: 'John Zikhali Road', o: 'Sydenham Road' },
  { n: 'Joseph Nduli Street', o: 'Russell Street' },
  { n: 'Julius Nyerere Avenue', o: 'Warwick Avenue' },
  { n: 'K E Masinga Road', o: 'Old Fort Road' },
  { n: 'Kenneth Kaunda Road', o: 'Northway' },
  { n: 'Khotha Mkhunya Road', o: 'Adams Road' },
  { n: 'Khuzimpi Shezi Road', o: 'Williams Road' },
  { n: 'King Cetshwayo Highway', o: 'Jan Smuts Highway' },
  { n: 'King Dinuzulu Road', o: 'Berea Road', box: [30.95, -29.875, 31.05, -29.82] },
  { n: 'Krishna Rabilal Road', o: 'Bikaner Road' },
  { n: 'Lenny Naidu Drive', o: 'Pelican Drive' },
  { n: 'Lillian Ngoyi Road', o: 'Windermere Road' },
  { n: 'M L Sultan Road', o: 'Centenary Road' },
  { n: 'Magwaza Maphalala Street', o: 'Gale Street' },
  { n: 'Mahatma Gandhi Road', o: 'Point Road' },
  { n: 'Margaret Mncadi Avenue', o: 'Victoria Embankment' },
  { n: 'Mary Thipe Street', o: 'Cato Manor Road' },
  { n: 'Masabalala Yengwa Avenue', o: 'NMR Avenue' },
  { n: 'Masobiya Mdluli Street', o: 'Fisher Street' },
  { n: 'Mathews Meyiwa Road', o: 'Stamford Hill Road' },
  { n: 'Maud Mfusi Street', o: 'St Georges Street' },
  { n: 'Mazisi Kunene Road', o: 'King George V Avenue' },
  { n: 'Monty Naicker Road', o: 'Pine Street' },
  { n: 'Moses Kotane Road', o: 'Abrey Road' },
  { n: 'Msizi Dube Road', o: 'Hull Road' },
  { n: 'Musa Dladla Drive', o: 'Newlands East Drive' },
  { n: 'O R Tambo Parade', o: 'Marine Parade' },
  { n: 'Peter Mokaba Ridge', o: 'Ridge Road' },
  { n: 'Peter Mokaba Road', o: 'North Ridge Road' },
  { n: 'Problem Mkhize Road', o: 'Cowey Road' },
  { n: 'Qashana Khuzwayo Road', o: 'Shepstone Road' },
  { n: 'R D Naidu Drive', o: 'Stanley Copley Drive' },
  { n: 'R K Khan Circle', o: 'Chatsworth Circle' },
  { n: 'Richard Walne Road', o: 'Canal Road' },
  { n: 'Rick Turner Road', o: 'Francois Road' },
  { n: 'Rodger Sishi Road', o: 'Blair Atholl Road' },
  { n: 'Ruth First Highway', o: 'Northern Freeway' },
  { n: 'Samora Machel Street', o: 'Aliwal Street' },
  { n: 'Sandile Thusi Road', o: 'Argyle Road' },
  { n: 'Sanele Nxumalo Lane', o: 'Dores Lane' },
  { n: 'Smiso Nkwanyana Road', o: 'Goble Road' },
  { n: 'Solomon Mahlangu Drive', o: 'Edwin Swales VC Drive' },
  { n: 'Sphiwe Zuma Avenue', o: 'Queen Mary Avenue' },
  { n: 'Stalwart Simelane Street', o: 'Stanger Street' },
  { n: 'Stephen Dlamini Road', o: 'Essenwood Road' },
  { n: 'Steve Biko Road', o: 'Mansfield Road' },
  { n: 'Swapo Road', o: 'Broadway' },
  { n: 'Sylvester Ntuli Road', o: 'Brickhill Road' },
  { n: 'Ushukela Drive', o: 'Watson Highway' },
  { n: 'Vusi Mzimela Road', o: 'Bellair Road' },
  { n: 'Z K Matthews Road', o: 'Nicholson Road' },
  { n: 'Zinto Cele Road', o: 'Bideford Road' }
];

export function normStreet(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\bdoctor\b/g, 'dr')
    .replace(/[^a-z0-9]/g, '');
}

const BY_NAME = new Map();
for (const r of RENAMED_STREETS) BY_NAME.set(normStreet(r.n), r);

// Old name for a road with no OSM old_name: '' when unknown. lon/lat = any
// point of the way (for the `box` check).
export function curatedOldName(newName, lon, lat) {
  const r = BY_NAME.get(normStreet(newName));
  if (!r) return '';
  if (r.box && !(lon >= r.box[0] && lon <= r.box[2] && lat >= r.box[1] && lat <= r.box[3])) return '';
  return r.o;
}
