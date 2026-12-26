export type Spot = 'college' | 'elementary' | 'middle' | 'high' | 'school' | 'park' | 'sight' | 'bridge' | 'museum' | 'zoo' | 'ride' | 'stadium' | 'station' | 'mall' | 'market' | 'hospital' | 'library' | 'hall' | 'church';

/** Name on the map, first zoom step it shows at (1 = whole region, 3 = city), latitude, longitude, and
 * the OpenStreetMap names of the same place when they differ. */
type Landmark = [name: string, level: 1 | 2 | 3, lat: number, lng: number, ...osmNames: string[]];

/** Well-known Bay Area places. The map tiles only carry schools, parks and sights from zoom 14, so
 * these are kept here to show them earlier. Positions come from OpenStreetMap. */
const LANDMARKS: Partial<Record<Spot, Landmark[]>> = {
  college: [
    ['Stanford University', 1, 37.4313, -122.1694],
    ['UC Berkeley', 1, 37.8719, -122.2585, 'University of California, Berkeley'],
    ['San José State', 1, 37.3352, -121.8811],
    ['Santa Clara University', 2, 37.3486, -121.9365],
    ['SF State', 2, 37.7245, -122.48, 'San Francisco State University'],
    ['Cal State East Bay', 2, 37.6564, -122.0567],
    ['Diablo Valley College', 2, 37.9687, -122.0704],
    ["Saint Mary's College", 2, 37.841, -122.1095, "Saint Mary's College of California"],
    ['Dominican University', 2, 37.9801, -122.5143, 'Dominican University of California'],
    ['University of San Francisco', 3, 37.7794, -122.4514],
    ['UCSF', 3, 37.7627, -122.4583, 'University of California, San Francisco'],
    ['De Anza College', 3, 37.3195, -122.0449],
    ['Foothill College', 3, 37.3617, -122.1283],
    ['City College of SF', 3, 37.7258, -122.4504, 'City College of San Francisco (CCSF) Ocean Campus'],
    ['College of San Mateo', 3, 37.535, -122.3348],
    ['Skyline College', 3, 37.6303, -122.4661],
    ['Cañada College', 3, 37.4478, -122.2652],
    ['Ohlone College', 3, 37.5298, -121.9145],
    ['Chabot College', 3, 37.6431, -122.1075],
    ['Las Positas College', 3, 37.7127, -121.7972],
    ['Evergreen Valley College', 3, 37.3011, -121.7637],
    ['West Valley College', 3, 37.2638, -122.0097],
    ['Mission College', 3, 37.3924, -121.9829],
    ['College of Marin', 3, 37.9508, -122.5478],
    ['Laney College', 3, 37.7942, -122.2608],
  ],
  park: [
    ['Mount Tamalpais', 1, 37.904, -122.604],
    ['Point Reyes', 1, 38.04, -122.8],
    ['Mount Diablo', 1, 37.8817, -121.9141],
    ['Big Basin Redwoods', 1, 37.172, -122.222],
    ['Henry W. Coe', 1, 37.187, -121.547, 'Henry Willard Coe State Park'],
    ['Golden Gate Park', 2, 37.7694, -122.4822],
    ['Presidio', 2, 37.7988, -122.4646, 'Presidio of San Francisco'],
    ['Muir Woods', 2, 37.8912, -122.5715],
    ['Angel Island', 2, 37.8623, -122.431],
    ['Tilden Park', 2, 37.8958, -122.2445, 'Charles Lee Tilden Regional Park'],
    ['Redwood Regional Park', 2, 37.808, -122.15],
    ['Lake Chabot', 2, 37.729, -122.105],
    ['Coyote Hills', 2, 37.554, -122.09],
    ['Mission Peak', 2, 37.5125, -121.8809],
    ['Alum Rock Park', 2, 37.3987, -121.8032],
    ['Shoreline Park', 2, 37.4302, -122.0824],
    ['Rancho San Antonio', 2, 37.3322, -122.0891],
    ['Almaden Quicksilver', 2, 37.195, -121.86],
    ['San Bruno Mountain', 2, 37.6874, -122.4355],
    ['Castle Rock', 2, 37.2286, -122.0961],
    ['Lands End', 3, 37.7838, -122.5068],
    ['Dolores Park', 3, 37.7598, -122.4271, 'Mission Dolores Park'],
    ['Twin Peaks', 3, 37.7528, -122.4475],
    ['McLaren Park', 3, 37.7175, -122.4175, 'John McLaren Park'],
    ['Kelley Park', 3, 37.3234, -121.8588],
    ['Municipal Rose Garden', 3, 37.3318, -121.9286],
    ['Vasona Lake', 3, 37.244, -121.965],
    ['Coyote Point', 3, 37.588, -122.3273, 'Coyote Point Recreation Area'],
    ['Lake Merritt', 3, 37.804, -122.258],
  ],
  sight: [
    ['Alcatraz', 2, 37.8267, -122.4228, 'Alcatraz Island'],
    ['Lick Observatory', 2, 37.3432, -121.6453],
    ['Filoli', 2, 37.4699, -122.3114, 'Filoli Estate'],
    ["Fisherman's Wharf", 3, 37.8081, -122.4166],
    ['Pier 39', 3, 37.8087, -122.4098],
    ['Coit Tower', 3, 37.8024, -122.4058],
    ['Palace of Fine Arts', 3, 37.8029, -122.4484],
    ['Ferry Building', 3, 37.7955, -122.3937],
    ['Lombard Street', 3, 37.8021, -122.4187],
    ['Painted Ladies', 3, 37.7762, -122.4328],
    ['Winchester Mystery House', 3, 37.3183, -121.951],
    ['Ghirardelli Square', 3, 37.8059, -122.423],
    ['Transamerica Pyramid', 3, 37.7952, -122.4028],
    ["Dragon's Gate", 3, 37.7907, -122.4056, 'Dragon Gate'],
    ['Union Square', 3, 37.7879, -122.4075],
    ['Jack London Square', 3, 37.794, -122.277],
  ],
  ride: [
    ['Great America', 2, 37.3954, -121.9721, "California's Great America"],
    ['Six Flags Discovery Kingdom', 2, 38.1386, -122.2339],
  ],
  zoo: [
    ['SF Zoo', 2, 37.7327, -122.5024, 'San Francisco Zoo'],
    ['Oakland Zoo', 2, 37.7508, -122.1452],
    ['Happy Hollow', 3, 37.3259, -121.8628, 'Happy Hollow Park and Zoo'],
  ],
  museum: [
    ['Exploratorium', 3, 37.8009, -122.3985],
    ['Academy of Sciences', 3, 37.7698, -122.4661, 'California Academy of Sciences'],
    ['de Young Museum', 3, 37.7715, -122.4691],
    ['SFMOMA', 3, 37.7859, -122.4007, 'San Francisco Museum of Modern Art'],
    ['Legion of Honor', 3, 37.7846, -122.501],
    ['Computer History Museum', 3, 37.4143, -122.0775],
    ['The Tech Interactive', 3, 37.3314, -121.8902],
    ['Hiller Aviation Museum', 3, 37.5127, -122.2529],
    ['Oakland Museum', 3, 37.7986, -122.2636, 'Oakland Museum of California'],
  ],
  stadium: [
    ['Oracle Park', 2, 37.7786, -122.3895],
    ["Levi's Stadium", 2, 37.403, -121.9697],
    ['Chase Center', 3, 37.7679, -122.3874],
    ['SAP Center', 3, 37.3329, -121.9012],
    ['PayPal Park', 3, 37.3513, -121.9247],
    ['Oakland Coliseum', 3, 37.7516, -122.2005, 'Oakland-Alameda County Coliseum'],
    ['Stanford Stadium', 3, 37.4345, -122.162],
    ['Memorial Stadium', 3, 37.871, -122.2507, 'California Memorial Stadium'],
  ],
  bridge: [
    ['Golden Gate Bridge', 1, 37.8183, -122.4784],
    ['Bay Bridge', 2, 37.7983, -122.3778],
  ],
  mall: [
    ['Valley Fair', 2, 37.3253, -121.9448, 'Westfield Valley Fair', 'Valley Fair Westfield'],
    ['Stanford Shopping Center', 2, 37.4432, -122.1709],
    ['Great Mall', 2, 37.4157, -121.8977],
    ['Santana Row', 3, 37.3208, -121.9483],
    ['Oakridge', 3, 37.2525, -121.863, 'Westfield Oakridge'],
    ['Eastridge', 3, 37.3251, -121.8142],
    ['The Pruneyard', 3, 37.288, -121.9335],
    ['Westgate Center', 3, 37.2923, -121.9885],
    ['Cupertino Village', 3, 37.3364, -122.015],
    ['San Antonio Center', 3, 37.4025, -122.1088],
    ['Hillsdale Shopping Center', 3, 37.5373, -122.3005],
    ['Serramonte Center', 3, 37.672, -122.4713],
    ['Stonestown Galleria', 3, 37.7282, -122.477, 'Stonestown Galleria Mall'],
    ['Japan Center', 3, 37.7852, -122.43, 'Japan Center West', 'Japan Center East'],
    ['Stoneridge', 3, 37.6954, -121.9289, 'Stoneridge Shopping Center'],
    ['Premium Outlets', 3, 37.699, -121.8442, 'San Francisco Premium Outlets'],
    ['Bishop Ranch', 3, 37.7635, -121.9587, 'City Center Bishop Ranch'],
    ['Broadway Plaza', 3, 37.8956, -122.058],
    ['Sunvalley', 3, 37.9676, -122.061, 'Sun Valley Mall'],
    ['Southland Mall', 3, 37.6518, -122.1012],
    ['Bayfair Center', 3, 37.7004, -122.1266, 'Bayfair Center Mall'],
    ['NewPark Mall', 3, 37.5264, -122.0015, 'Newpark Mall'],
    ['Northgate Mall', 3, 38.0036, -122.5451],
  ],
  hall: [
    ['SF City Hall', 3, 37.7793, -122.4193, 'San Francisco City Hall'],
  ],
  church: [
    ['Grace Cathedral', 3, 37.7918, -122.4135],
    ['Mission Dolores', 3, 37.7644, -122.427, 'Mission Dolores Basilica'],
    ["St. Mary's Cathedral", 3, 37.784, -122.4253],
    ['Saints Peter and Paul', 3, 37.8016, -122.4102],
    ['Holy Virgin Cathedral', 3, 37.7803, -122.4862],
    ['Cathedral of Christ the Light', 3, 37.8102, -122.2633],
    ['Oakland Temple', 3, 37.8078, -122.1991],
    ['Stanford Memorial Church', 3, 37.4269, -122.1705],
    ['Cathedral Basilica of St. Joseph', 3, 37.3341, -121.8905],
    ['Mission Santa Clara', 3, 37.3493, -121.9414],
    ['Mission San José', 3, 37.5327, -121.9191],
    ['Mission San Rafael', 3, 37.9747, -122.528],
  ],
};

const entries = Object.entries(LANDMARKS) as [Spot, Landmark[]][];

export const landmarks = {
  type: 'FeatureCollection' as const,
  features: entries.flatMap(([spot, list]) => list.map(([name, level, lat, lng]) => ({
    type: 'Feature' as const, properties: { spot, name, level }, geometry: { type: 'Point' as const, coordinates: [lng, lat] },
  }))),
};

/** Still in the map data although the building is gone. */
const GONE = ['Vallco Mall'];

/** Names the tiles should not draw: already drawn from the list above, or gone. */
export const landmarkNames = [...new Set([...GONE, ...entries.flatMap(([, list]) => list.flatMap(([name, , , , ...osm]) => [name, ...osm]))])]
  .flatMap((name) => (name.includes("'") ? [name, name.replaceAll("'", '’')] : [name]));

/** Grocery and big-box chains worth a landmark icon; small markets would crowd the map. */
export const chains = ['Costco', 'Costco Wholesale', 'Target', 'Safeway', 'Whole Foods Market', "Trader Joe's", 'Trader Joe’s', '99 Ranch Market', 'H Mart', 'HMart', 'Hankook Supermarket', 'Mitsuwa Marketplace', 'Seafood City', 'Tokyo Central', 'Nijiya Market', 'Lion Market', 'Lion Supermarket', 'Marina Food', 'Berkeley Bowl'];

/** Libraries named after a town have no "Public" or "Branch" in the name. The rest without those words
 * are mostly university and office libraries. */
export const townLibraries = ['Cupertino', 'Milpitas', 'Campbell', 'Saratoga', 'Los Altos', 'Los Gatos', 'Morgan Hill', 'Gilroy', 'Fremont Main', 'Union City', 'Newark', 'Hayward', 'Castro Valley', 'Dublin', 'Pleasanton', 'Albany', 'Central Park', 'San Mateo Main', 'San Francisco Main', 'Foster City', 'Belmont', 'San Carlos', 'Millbrae', 'Lafayette', 'Orinda', 'Danville', 'San Ramon', 'Walnut Creek'].map((town) => `${town} Library`);
