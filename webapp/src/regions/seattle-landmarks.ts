import type { Landmark, Spot } from '../map/landmarks';

/** Well-known places in King County, shown before the map tiles carry them (zoom 14). Positions come from
 * OpenStreetMap, mostly through Overture Maps. */
export const LANDMARKS: Partial<Record<Spot, Landmark[]>> = {
  college: [
    ['University of Washington', 1, 47.6569, -122.3047],
    ['Seattle University', 2, 47.6095, -122.3168],
    ['Seattle Pacific University', 2, 47.649, -122.3618],
    ['UW Bothell', 2, 47.76, -122.1906, 'University of Washington Bothell', 'University of Washington, Bothell'],
    ['Bellevue College', 2, 47.5854, -122.1484],
    ['Northwest University', 3, 47.6579, -122.1917],
    ['North Seattle College', 3, 47.6996, -122.3324],
    ['South Seattle College', 3, 47.5484, -122.3519],
    ['Seattle Central College', 3, 47.6162, -122.3217],
    ['Shoreline Community College', 3, 47.749, -122.3598],
    ['Highline College', 3, 47.3884, -122.3025],
    ['Green River College', 3, 47.314, -122.1781],
    ['Lake Washington Tech', 3, 47.7049, -122.1655, 'Lake Washington Institute of Technology'],
  ],
  park: [
    ['Discovery Park', 2, 47.6618, -122.4198],
    ['Marymoor Park', 2, 47.659, -122.1135],
    ['Cougar Mountain', 1, 47.5261, -122.1057, 'Cougar Mountain Regional Wildland Park'],
    ['Tiger Mountain', 1, 47.4791, -121.9508, 'Tiger Mountain State Forest', 'West Tiger Mountain Natural Resources Conservation Area'],
    ['Saint Edward State Park', 2, 47.7317, -122.2547],
    ['Gas Works Park', 3, 47.6457, -122.3355],
    ['Green Lake Park', 2, 47.6777, -122.3364],
    ['Volunteer Park', 3, 47.6304, -122.3156],
    ['Washington Park Arboretum', 2, 47.636, -122.2922],
    ['Seward Park', 2, 47.5549, -122.2528],
    ['Golden Gardens Park', 3, 47.6922, -122.4023],
    ['Lincoln Park', 3, 47.5314, -122.3972],
    ['Kerry Park', 3, 47.6294, -122.3599],
    ['Magnuson Park', 2, 47.6818, -122.2564, 'Warren G. Magnuson Park'],
    ['Carkeek Park', 3, 47.7096, -122.3708],
    ['Luther Burbank Park', 3, 47.5902, -122.2272],
    ['Bellevue Downtown Park', 3, 47.6125, -122.2043, 'Downtown Park'],
    ['Gene Coulon Park', 3, 47.5098, -122.2044, 'Gene Coulon Memorial Beach Park'],
    ['Juanita Bay Park', 3, 47.6984, -122.2066],
    ['Lake Sammamish State Park', 2, 47.561, -122.0571],
    ['Alki Beach', 2, 47.5817, -122.4058, 'Alki Beach Park'],
    ['Saltwater State Park', 3, 47.374, -122.3226],
    ['Dash Point State Park', 3, 47.3139, -122.4052],
    ['Flaming Geyser State Park', 2, 47.2769, -122.0223],
  ],
  sight: [
    ['Space Needle', 2, 47.6205, -122.3493],
    ['Pike Place Market', 2, 47.6095, -122.3417],
    ['Snoqualmie Falls', 1, 47.5417, -121.8379],
    ['Seattle Great Wheel', 3, 47.6062, -122.3425],
    ['Smith Tower', 3, 47.602, -122.3317],
    ['Amazon Spheres', 3, 47.6158, -122.3395, 'The Spheres'],
    ['Fremont Troll', 3, 47.6511, -122.3472],
    ['Ballard Locks', 3, 47.6665, -122.3963, 'Hiram M. Chittenden Locks'],
    ['Pioneer Square', 3, 47.6021, -122.3338, 'Pioneer Square Park'],
    ['Chateau Ste. Michelle', 3, 47.7293, -122.1497, 'Chateau Ste. Michelle Winery'],
    ['Alki Point Lighthouse', 3, 47.5763, -122.4206],
  ],
  ride: [
    ['Wild Waves', 2, 47.2741, -122.3098, 'Wild Waves Theme & Water Park', 'Wild Waves Theme and Water Park', 'Wild Waves Theme Park'],
  ],
  zoo: [
    ['Woodland Park Zoo', 2, 47.6684, -122.3509],
    ['Seattle Aquarium', 3, 47.6074, -122.3429],
    ['Cougar Mountain Zoo', 3, 47.5526, -122.08, 'Cougar Mountain Zoological Park'],
  ],
  museum: [
    ['MoPOP', 3, 47.6215, -122.3481, 'Museum of Pop Culture'],
    ['Seattle Art Museum', 3, 47.6073, -122.3379],
    ['Museum of Flight', 2, 47.5185, -122.2968, 'The Museum of Flight'],
    ['MOHAI', 3, 47.6276, -122.3366, 'Museum of History and Industry', 'Museum of History & Industry'],
    ['Chihuly Garden and Glass', 3, 47.6205, -122.3504],
    ['Pacific Science Center', 3, 47.6194, -122.3514],
    ['Burke Museum', 3, 47.6604, -122.3115, 'Burke Museum of Natural History and Culture'],
    ['Wing Luke Museum', 3, 47.5983, -122.3229, 'Wing Luke Museum of the Asian Pacific American Experience'],
    ['Asian Art Museum', 3, 47.6303, -122.3142, 'Seattle Asian Art Museum'],
    ['Bellevue Arts Museum', 3, 47.6153, -122.2011],
  ],
  stadium: [
    ['Lumen Field', 2, 47.5953, -122.3316],
    ['T-Mobile Park', 2, 47.5914, -122.3324],
    ['Climate Pledge Arena', 3, 47.622, -122.354],
    ['Husky Stadium', 3, 47.6504, -122.3018, 'Alaska Airlines Field at Husky Stadium'],
    ['ShoWare Center', 3, 47.3877, -122.2399, 'accesso ShoWare Center', 'ShoWare Center'],
    ['Starfire Sports', 3, 47.47, -122.2496],
  ],
  bridge: [
    ['SR 520 Bridge', 2, 47.6405, -122.259, 'Evergreen Point Floating Bridge', 'Governor Albert D. Rosellini Bridge—Evergreen Point'],
    ['West Seattle Bridge', 2, 47.5713, -122.355],
    ['I-90 Bridge', 2, 47.5896, -122.27, 'Lacey V. Murrow Memorial Bridge'],
  ],
  mall: [
    ['Bellevue Square', 2, 47.6171, -122.202],
    ['Southcenter', 2, 47.4589, -122.2584, 'Westfield Southcenter'],
    ['University Village', 3, 47.6631, -122.2989],
    ['Northgate Station', 3, 47.7061, -122.3259],
    ['Pacific Place', 3, 47.6129, -122.3353],
    ['Crossroads', 3, 47.6186, -122.1295, 'Crossroads Shopping Center', 'Crossroads Bellevue', 'Crossroads Mall'],
    ['Redmond Town Center', 3, 47.6706, -122.1192],
    ['Factoria', 3, 47.5747, -122.1718, 'The Marketplace at Factoria', 'Marketplace @ Factoria'],
    ['Lincoln Square', 3, 47.6168, -122.2009],
    ['The Landing', 3, 47.4982, -122.203],
    ['The Commons at Federal Way', 3, 47.3105, -122.3139, 'The Commons', 'Commons at Federal Way'],
    ['Outlet Collection Seattle', 3, 47.2992, -122.2459, 'The Outlet Collection Seattle', 'Outlet Collection | Seattle'],
    ['Kent Station', 3, 47.3845, -122.2351],
    ['Uwajimaya Village', 3, 47.5967, -122.327, 'Uwajimaya'],
    ['Totem Lake', 3, 47.7122, -122.1802, 'The Village at Totem Lake', 'Village at Totem Lake'],
    ['Gilman Village', 3, 47.5399, -122.0411],
    ['Issaquah Highlands', 3, 47.5427, -122.0173, 'Grand Ridge Plaza'],
    ['Great Wall Mall', 3, 47.4387, -122.2209, 'Great Wall Shopping Mall'],
  ],
  hall: [
    ['Seattle City Hall', 3, 47.6038, -122.3301],
  ],
  church: [
    ['St. James Cathedral', 3, 47.6077, -122.3259, 'Saint James Cathedral'],
    ["St. Mark's Cathedral", 3, 47.6319, -122.3213, "Saint Mark's Episcopal Cathedral", "Saint Mark's Cathedral", 'Saint Mark’s Episcopal Cathedral'],
    ['Seattle Temple', 3, 47.5841, -122.141, 'Seattle Washington Temple', 'Seattle Washington LDS Temple'],
  ],
};

/** Still in the map data although they are gone. */
export const GONE: string[] = [];

/** Grocery and big-box chains worth a landmark icon; small markets would crowd the map. */
export const chains = ['Costco', 'Costco Wholesale', 'Costco Business Center', 'Target', 'Safeway', 'QFC', 'Fred Meyer', 'Whole Foods Market', "Trader Joe's", 'Trader Joe’s', '99 Ranch Market', 'H Mart', 'HMart', 'Uwajimaya', 'PCC Community Markets', 'Metropolitan Market', 'Town & Country Market', 'Seafood City', 'T&T Supermarket', 'Asian Family Market'];

/** King County and Seattle libraries whose name does not say "Public" or "Branch". */
export const townLibraries = ['Auburn', 'Bellevue', 'Black Diamond', 'Bothell', 'Burien', 'Covington', 'Crossroads', 'Des Moines', 'Duvall', 'Enumclaw', 'Fairwood', 'Fall City', 'Federal Way', 'Issaquah', 'Kenmore', 'Kent', 'Kingsgate', 'Kirkland', 'Lake Forest Park', 'Lake Hills', 'Maple Valley', 'Mercer Island', 'Newcastle', 'Newport Way', 'North Bend', 'Redmond', 'Renton', 'Renton Highlands', 'Richmond Beach', 'Sammamish', 'Shoreline', 'Skyway', 'Snoqualmie', 'Tukwila', 'Vashon', 'White Center', 'Woodinville', 'Woodmont'].map((town) => `${town} Library`);
