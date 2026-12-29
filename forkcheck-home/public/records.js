// Public inspection samples from Santa Clara County. Snapshot taken December 26, 2026.
const records = [
  {
    "id": "PR0300664",
    "name": "Mi Tierra - Taqueria",
    "branch": "",
    "address": "889 Leong Dr, Mountain View",
    "lat": 37.4060985,
    "lon": -122.0657216,
    "visits": [
      {
        "ref": "DATGUAYYR",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": 60.0,
        "types": [
          "water",
          "temp",
          "sanitize",
          "hands"
        ],
        "follow": false,
        "count": 5,
        "note": tr("备餐区唯一的洗手池没有自来水，也缺洗手液和纸巾。检查员还看到员工只用水冲洗餐具。",
          "The only hand sink in the prep area had no running water, soap or paper towels. The inspector also saw a cook rinsing dishes with just water."),
        "quotes": [
          [
            "K06",
            "Only handwashing sink located in the food prep area lacked soap and paper towels."
          ],
          [
            "K07",
            "Measured tub of mayonnaise on shelf at 56F. Per cook, item was pulled out of the refrigerator 4 hours prior to inspection."
          ],
          [
            "K11",
            "Measured carne asada at hot holding unit at 126F. Per cook, asada was reheated and placed on the warmer 30 minutes prior to inspection."
          ],
          [
            "K14",
            "Observed cook rinsing dishes with just water and skipping the sanitizing step. 3 compartment sink was not properly set-up."
          ]
        ]
      },
      {
        "ref": "DAYTDX1NS",
        "date": "2025-06-13",
        "kind": "green",
        "score": 86.0,
        "types": [],
        "follow": false,
        "count": 4
      },
      {
        "ref": "DAS7R0NN6",
        "date": "2025-05-02",
        "kind": "green",
        "score": 87.0,
        "types": [],
        "follow": false,
        "count": 3
      }
    ]
  },
  {
    "id": "PR0302026",
    "name": "LHCF · Atria Willow Glen",
    "branch": "",
    "address": "1660 Gaton Dr, San Jose",
    "lat": 37.28989,
    "lon": -121.910319,
    "visits": [
      {
        "ref": "DALWOI0WP",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": 76.0,
        "types": [
          "roach",
          "temp"
        ],
        "follow": false,
        "count": 5,
        "note": tr("洗碗机下的消毒桶上发现一只活蟑螂。报告还记录了热食保温问题。",
          "One live cockroach turned up on a sanitizer bucket under the dish machine. The report also notes a hot holding problem."),
        "quotes": [
          [
            "K07",
            "Measured the following at PHFs holding in hot holding unit for less than 4 hours: grilled bacon cheese sandwich at 127F and beef gyro at 118F."
          ],
          [
            "K23",
            "Major: Found one LIVE cockroach on sanitizer bucket under dish machine."
          ]
        ]
      },
      {
        "ref": "DADGFYATN",
        "date": "2026-09-29",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": false,
        "count": 1
      },
      {
        "ref": "DAC4C5IXT",
        "date": "2025-02-27",
        "kind": "green",
        "score": 86.0,
        "types": [],
        "follow": false,
        "count": 4
      }
    ]
  },
  {
    "id": "PR0303428",
    "name": "Marufuku Ramen",
    "branch": "",
    "address": "374 University Av, Palo Alto",
    "lat": 37.4468674,
    "lon": -122.160646,
    "visits": [
      {
        "ref": "DAV0VMZSM",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": 73.0,
        "types": [
          "temp",
          "hands"
        ],
        "follow": false,
        "count": 6,
        "note": tr("员工碰过生牛肉，接着碰了舀溏心蛋的勺柄。保温器里的蛋测到 109–111°F，低于报告要求的 135°F。检查员当场要求换手套、洗手，店里给食物加了计时器。",
          "An employee touched raw beef, then the handle of the spoon for soft boiled eggs. Eggs in the warmer measured 109–111°F, below the 135°F the report asks for. The inspector had them change gloves and wash hands on the spot, and the shop put timers on the food."),
        "quotes": [
          [
            "K05",
            "Observed employee touching raw sliced frozen wagyu beef and place in ramen bowl, then proceeded to touch handle of spoon used to scoop out soft boiled eggs."
          ],
          [
            "K07",
            "Measured chicken karage, pork katsu between 115-120F. Food was fried 15 -20 minutes ago. Soft boiled egg in table top warmer measured at 109F-111F"
          ]
        ]
      }
    ]
  },
  {
    "id": "PR0303568",
    "name": "Salmon Guys",
    "branch": "",
    "address": "306 Willow St, San Jose",
    "lat": 37.3177596,
    "lon": -121.8841928,
    "visits": [
      {
        "ref": "DAYTUEJG3",
        "date": "2026-12-23",
        "kind": "red",
        "score": 80.0,
        "types": [
          "water"
        ],
        "follow": false,
        "count": 6,
        "note": tr("三槽水池的水温最高只有 60°F，报告列为热水供应问题。",
          "Water at the three-compartment sink got no warmer than 60°F. The report lists it as a hot water problem."),
        "quotes": [
          [
            "K21",
            "At the three compartment sink, water measured at a maximum of 60F."
          ]
        ]
      },
      {
        "ref": "DAFLHMQMR",
        "date": "2025-08-14",
        "kind": "green",
        "score": 91.0,
        "types": [],
        "follow": false,
        "count": 4
      }
    ]
  },
  {
    "id": "PR0307317",
    "name": "UME Tea",
    "branch": "Mountain View",
    "address": "220 Castro St, Mountain View",
    "lat": 37.3936629,
    "lon": -122.079458,
    "visits": [
      {
        "ref": "DA41WXW4Y",
        "date": "2026-07-14",
        "kind": "green",
        "score": 86.0,
        "types": [],
        "follow": false,
        "count": 5,
        "note": tr("冷柜里的牛奶测到 50°F。储物区和拖把池一带发现飞虫和干鼠粪。检查结果是绿牌，这些问题仍然记在报告里。",
          "Milk in a cooler measured 50°F. The inspector found flying insects and dry rodent droppings around the storage area and mop sink. It still got a green placard, and the problems are still in the report."),
        "quotes": [
          [
            "K06",
            "empty paper towel dispenser and utensils in handsink next to ice maker"
          ],
          [
            "K07",
            "milk in 2 door worktop cooler next to ice maker and glass door beverage cooler at 50F. advised operator not to store milk in the units until corrected"
          ],
          [
            "K14",
            "empty quat ammonium sanitizer to 3 comp sink dispenser [COS]empty sanitizer container replaced"
          ],
          [
            "K23",
            "flying insects and dry rodent dropping in storage area/mop sink. verified semi monthly pest control services"
          ]
        ]
      },
      {
        "ref": "DAOYFIAZH",
        "date": "2025-08-12",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0
      },
      {
        "ref": "DA0R7RVLW",
        "date": "2025-07-29",
        "kind": "green",
        "score": 87.0,
        "types": [],
        "follow": false,
        "count": 5
      }
    ]
  },
  {
    "id": "PR0330423",
    "name": "Ocean Pearl",
    "branch": "",
    "address": "206 Barber Ct, Milpitas",
    "lat": 37.423421,
    "lon": -121.918513,
    "visits": [
      {
        "ref": "DAN7OSCYU",
        "date": "2026-12-23",
        "kind": "red",
        "score": null,
        "types": [
          "roach"
        ],
        "follow": true,
        "count": 1,
        "note": tr("检查员在炒锅炉下和洗碗区发现活蟑螂。这是一次复查，当天仍是红牌。",
          "The inspector found live cockroaches under a wok stove and in the dishwashing area. This was a follow-up, and it was still red that day."),
        "quotes": [
          [
            "K23",
            "1. Observed German cockroach activity: Documented in the following areas: - At the back cook-line, adjacent to the duck oven, on the floor underneath a wok stove, observed a singular live nymph cockroach - At the dishwashing area, on the lip of the b…"
          ]
        ]
      },
      {
        "ref": "DAQNMYTRP",
        "date": "2026-12-08",
        "kind": "red",
        "score": null,
        "types": [
          "roach"
        ],
        "follow": true,
        "count": 1
      },
      {
        "ref": "DAKPQGBH3",
        "date": "2026-11-23",
        "kind": "red",
        "score": null,
        "types": [
          "roach",
          "temp",
          "hands"
        ],
        "follow": false,
        "count": 3
      }
    ]
  },
  {
    "id": "PR0360456",
    "name": "La Ceiba Mariscos",
    "branch": "",
    "address": "1161 S King Rd, San Jose",
    "lat": 37.3386842,
    "lon": -121.8420628,
    "visits": [
      {
        "ref": "DASXYWNCO",
        "date": "2026-12-22",
        "kind": "yellow",
        "score": null,
        "types": [
          "food",
          "temp"
        ],
        "follow": true,
        "count": 4,
        "note": tr("操作台上的生虾和培根卷豆腐测到 65°F，店里也拿不出这批生蚝的来源标签。",
          "Raw shrimp and bacon-wrapped tofu on a prep table measured 65°F, and the shop couldn’t show source tags for its oysters."),
        "quotes": [
          [
            "K07",
            "At the back kitchen area, on a prep table, a container of raw shrimp and tofu wrapped with raw bacon measured 65F. Per the employee working at the cook-line, she had finished preparing them approximately 45 minutes prior."
          ],
          [
            "K16",
            "Facility could not provide shellstock tags for a container of 24 oysters maintained in a bucket in the walk-in cooler. Per discussion with the owner and staff, shellstock tags had been thrown away last Saturday (3 days prior)."
          ]
        ]
      },
      {
        "ref": "DACIP944Y",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": null,
        "types": [
          "temp",
          "sanitize",
          "hands"
        ],
        "follow": false,
        "count": 11,
        "note": tr("炒菜区的洗手池缺洗手液。烤架上装熟辣椒的容器测到 107°F，报告还记录了冷却和餐具消毒问题。",
          "The hand sink at the cook line had no soap or paper towels. A container of cooked peppers on the grill measured 107°F. The report also notes problems with food cooling and dish sanitizing."),
        "quotes": [
          [
            "K05",
            "Employee observed opening a preparation refrigerator, removed pieces of raw beef, placed them onto the grill, wiped gloved hands on a soiled wiping cloth, then proceeded to begin rolling a customer's burrito."
          ],
          [
            "K06",
            "Of the two hand sinks in the main kitchen: - Hand sink at the cook-line lacked soap and paper towels. Employee working at the cook-line observed repeatedly wiping their hands on a soiled wiping cloth maintained in ambient. - Hand sink at the side kit…"
          ],
          [
            "K07",
            "In a container maintained on the grill, cooked peppers measured 107F. Per employees, peppers had been cooked approximately 45 minutes prior. In the left-side preparation refrigerator at the side kitchen, raw shrimp measured 54F, and pico de gallo mea…"
          ],
          [
            "K09",
            "In the walk-in refrigerator, on shelving, two deep containers of frijoles measured between 48F and 49F. Per the owner and staff, beans had been cooked yesterday afternoon, then placed into the unit and maintained inside overnight to cool."
          ]
        ]
      },
      {
        "ref": "DAKUFLGAN",
        "date": "2026-04-10",
        "kind": "green",
        "score": 81.0,
        "types": [],
        "follow": false,
        "count": 8
      }
    ]
  },
  {
    "id": "PR0370325",
    "name": "IJ Sushi Burrito",
    "branch": "",
    "address": "2855 Stevens Creek Bl #2473, Santa Clara",
    "lat": 37.3240349999,
    "lon": -121.9464667,
    "visits": [
      {
        "ref": "DAQWHMGTU",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": null,
        "types": [
          "sanitize"
        ],
        "follow": false,
        "count": 4,
        "note": tr("员工用沾着消毒液的湿布擦过刀，接着就切食物，没有按要求完成清洗、冲洗、消毒和风干。",
          "An employee wiped a knife with a damp cloth soaked in sanitizer and went straight on to cutting food, without washing, rinsing, sanitizing and air drying it as required."),
        "quotes": [
          [
            "K14",
            "Employee had used damp wiping cloth with sanitizer to clean off knife and proceed to cut the sushi burrito. The wiping cloths are stored on a shelf and are wet/soaked with sanitizer."
          ]
        ]
      },
      {
        "ref": "DADLQHU0L",
        "date": "2026-10-16",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0
      },
      {
        "ref": "DACTBIT2M",
        "date": "2026-10-08",
        "kind": "yellow",
        "score": 64.0,
        "types": [
          "water",
          "temp",
          "hands"
        ],
        "follow": false,
        "count": 8
      }
    ]
  },
  {
    "id": "PR0372983",
    "name": "Deccan Morsels",
    "branch": "",
    "address": "1111 W El Camino Real #137, Sunnyvale",
    "lat": 37.3730481,
    "lon": -122.0530281,
    "visits": [
      {
        "ref": "DAQZCABMD",
        "date": "2026-12-22",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0
      },
      {
        "ref": "DAMBRBE2E",
        "date": "2026-12-21",
        "kind": "red",
        "score": null,
        "types": [
          "roach",
          "rodent"
        ],
        "follow": false,
        "count": 1,
        "note": tr("冷柜下发现活蟑螂，后仓的茶包内、货架下方和厨房还发现了鼠粪。",
          "Live cockroaches were found under a cooler. There were rodent droppings inside tea bags and under shelves in the back storage room, and around the kitchen."),
        "quotes": [
          [
            "K23",
            "1. Observed Vermin: Documented in the following areas: Observed live cockroaches under the soda front cooler, rodent droppings in the back storage room inside the tea bags and under shelves and in various areas throughout the kitchen. 2. Photographs:…"
          ]
        ]
      },
      {
        "ref": "DAS4WVKYC",
        "date": "2026-01-19",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0
      }
    ]
  },
  {
    "id": "PR0377858",
    "name": "King Tully Shell",
    "branch": "",
    "address": "1698 Tully Rd, San Jose",
    "lat": 37.322153,
    "lon": -121.825963,
    "visits": [
      {
        "ref": "DAJSPKABT",
        "date": "2026-12-21",
        "kind": "yellow",
        "score": 64.0,
        "types": [
          "food",
          "temp",
          "sanitize"
        ],
        "follow": false,
        "count": 8,
        "note": tr("制冰机挡板上有黑褐色霉状物，冰块接触到了挡板。检查员还记录了冷藏温度问题。",
          "There was a black and brown mold-like substance on the ice machine’s baffle, and the ice was touching it. The inspector also noted refrigeration temperatures."),
        "quotes": [
          [
            "K07",
            "[REPEAT] The following Potentially Hazardous Food (PHF) items measured above 41°F in the open air display cooler: 1. Peeled, hard boiled eggs 68°F 2. String cheese 67°F 3. Chobani yogurt protein drink 66°F 4. Clio greek yogurt bars 66°F The ambient t…"
          ],
          [
            "K13",
            "[REPEAT] Observed ice touching back baffle of ice machine that had black and brown mold like substance on it."
          ],
          [
            "K14",
            "[REPEAT] Observed brown and black mold-like substance on white baffle in downstairs ice machine. Ice is touching baffle."
          ]
        ]
      },
      {
        "ref": "DA80YJ3LB",
        "date": "2025-06-17",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 2
      },
      {
        "ref": "DAG8S8CZR",
        "date": "2025-06-13",
        "kind": "yellow",
        "score": 67.0,
        "types": [
          "food",
          "temp"
        ],
        "follow": false,
        "count": 9
      }
    ]
  },
  {
    "id": "PR0410975",
    "name": "Burma Roots",
    "branch": "",
    "address": "1100 Lincoln Av #101, San Jose",
    "lat": 37.294625,
    "lon": -121.891019,
    "visits": [
      {
        "ref": "DAYCD7IX1",
        "date": "2026-12-22",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0
      },
      {
        "ref": "DAZJFPP0O",
        "date": "2026-12-21",
        "kind": "red",
        "score": 56.0,
        "types": [
          "roach",
          "food",
          "hands"
        ],
        "follow": false,
        "count": 12,
        "note": tr("检查员发现一只活的德国小蠊，吧台酒瓶里也有果蝇。洗手池缺纸巾。",
          "The inspector found live German cockroaches, and fruit flies in a liquor bottle at the bar. A hand sink had no paper towels."),
        "quotes": [
          [
            "K06",
            "*MAJOR* 1. Handwash sink next to warewashing/food prep area lacked paper towels."
          ],
          [
            "K13",
            "About 3-4 fruit flys observed inside 10oz of Maker's Mark bottle at bar."
          ],
          [
            "K23",
            "1. Observed Vermin: Documented in the following areas: One live adult german cockroach on dishwaher, one dead german cockroach on secondary handwash station near warewashing area, and one live german nymph on floor behind dish washer. 2. Photographs:…"
          ]
        ]
      },
      {
        "ref": "DAZDJWZLE",
        "date": "2025-08-19",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": false,
        "count": 3
      }
    ]
  },
  {
    "id": "PR0415489",
    "name": "UME Tea",
    "branch": "Great Mall",
    "address": "450 Great Mall Dr #139A, Milpitas",
    "lat": 37.4129899,
    "lon": -121.8974547,
    "visits": [
      {
        "ref": "DA5EM0I4A",
        "date": "2026-10-19",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 0,
        "note": tr("复查通过，这次没有列出违规，也没有重新打分。",
          "Passed the follow-up. No violations listed and no new score.")
      },
      {
        "ref": "DAVBI6TV9",
        "date": "2026-10-08",
        "kind": "yellow",
        "score": 61.0,
        "types": [
          "temp",
          "sanitize"
        ],
        "follow": false,
        "count": 10,
        "note": tr("燕麦奶测到 61°F，牛奶 52°F，冰浴里的冰已经融化。糯米超过标注的使用时间，洗餐具时还跳过了消毒。",
          "Oat milk measured 61°F and milk 52°F, and the ice baths had completely melted. Sticky rice was used past its time limit, and an employee skipped the sanitizing step when washing dishes."),
        "quotes": [
          [
            "K07",
            "At the side of the front service area on prep tables, oat milk measured 61F and milk measured 52F while maintained in completely melted ice baths. Per staff, milks had been removed from refrigeration and placed into ice baths approximately 2.5 hours …"
          ],
          [
            "K08",
            "Sticky rice subjected to time as a public health control observed time labeled: 11:10 AM to 3:10 PM. Sticky rice observed in-use at 3:39 PM, after the 4-hour mark. Written procedures for time as a public health control could not be provided."
          ],
          [
            "K14",
            "1. Employee observed skipping the sanitizing step during manual warewashing at the three compartment sink. Per staff, dishes are washed using soap, but not sanitizer."
          ]
        ]
      },
      {
        "ref": "DARJ00KQ7",
        "date": "2025-11-20",
        "kind": "green",
        "score": 88.0,
        "types": [],
        "follow": false,
        "count": 5
      }
    ]
  },
  {
    "id": "PR0423653",
    "name": "Din Tai Fung",
    "branch": "Valley Fair",
    "address": "2855 Stevens Creek Blvd #1259, Santa Clara",
    "lat": 37.3253266,
    "lon": -121.9453800999,
    "visits": [
      {
        "ref": "DABL5LA7S",
        "date": "2026-09-08",
        "kind": "green",
        "score": 100.0,
        "types": [],
        "follow": false,
        "count": 0
      },
      {
        "ref": "DAVCTPCTX",
        "date": "2025-09-18",
        "kind": "green",
        "score": 100.0,
        "types": [],
        "follow": false,
        "count": 0
      }
    ]
  },
  {
    "id": "PR0433565",
    "name": "Home Eat",
    "branch": "",
    "address": "605 Great Mall Dr #FC-5, Milpitas",
    "lat": 37.4162358,
    "lon": -121.8965893999,
    "visits": [
      {
        "ref": "DAGTNUJPZ",
        "date": "2026-12-23",
        "kind": "yellow",
        "score": 61.0,
        "types": [
          "temp",
          "sanitize"
        ],
        "follow": false,
        "count": 7,
        "note": tr("室温存放的熟珍珠没有标记时间。检查员还看到员工洗餐具时跳过了消毒步骤。",
          "Cooked boba kept at room temperature had no time marking. The inspector also saw an employee skip the sanitizing step when washing dishes."),
        "quotes": [
          [
            "K07",
            "1. Cooked steam chicken, beef tripe, chicken feet and chicken gizzard in cold prep inserts at front service line measured 47-55F. Items were place in this unit from walk in cooler at 11:55am."
          ],
          [
            "K08",
            "1. Cooked boba held at room temperature measured 73F had no time marking. 2. Steam table food item did not have correct time. Time log was from yesterday."
          ],
          [
            "K09",
            "The following items were measured between 73-102F in deep conatiners in the walk in cooler. Employee stated items were placed in walk in for cooling three hours ago in. 1. 2X- tub Popcorn chicken (~15 lbs) 2. 1x- Container cooked beef (~20 lbs) 3.1x-…"
          ],
          [
            "K14",
            "Employee skipped sanitation step when actively warewashing."
          ]
        ]
      },
      {
        "ref": "DAHON8D5O",
        "date": "2026-06-16",
        "kind": "green",
        "score": null,
        "types": [],
        "follow": true,
        "count": 4
      },
      {
        "ref": "DAN08W96K",
        "date": "2026-06-08",
        "kind": "yellow",
        "score": 58.0,
        "types": [
          "temp"
        ],
        "follow": false,
        "count": 10
      }
    ]
  },
  {
    "id": "PR0451496",
    "name": "UME Tea",
    "branch": "Stanford",
    "address": "520 Lasuen Mall, Stanford",
    "lat": 37.4251734,
    "lon": -122.1704029,
    "visits": [
      {
        "ref": "DA5IPZQSF",
        "date": "2026-08-11",
        "kind": "green",
        "score": 100.0,
        "types": [],
        "follow": false,
        "count": 0
      },
      {
        "ref": "DA6SPYGJL",
        "date": "2026-02-04",
        "kind": "green",
        "score": 100.0,
        "types": [],
        "follow": false,
        "count": 0
      }
    ]
  }
];

// One King County sample, kept separate from the Santa Clara search index.
const village = {
  id: 'PFE-PR-3142760', king: true, name: tr('鼎泰丰', 'Din Tai Fung'), branch: 'U Village',
  address: '2621 NE 46th St, Seattle', lat: 47.66164, lon: -122.29922,
  grade: 'Good', source: 'https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa/explore/query/SELECT%20%60inspection_date%60%2C%60inspection_result%60%2C%60inspection_score%60%2C%60violation_type%60%2C%60violation_description%60%2C%60violation_points%60%2C%60inspection_type%60%2C%60name%60%20WHERE%20%60business_id%60%20%3D%20%22PFE-PR-3142760%22%20ORDER%20BY%20%60inspection_date%60%20DESC/page/filter',
  visits: ['2026-09-14','2026-04-03','2025-10-02'].map(date => ({
    date, kind: 'green', points: 0, types: [],
    note: tr('检查合格，县里记录的扣分为 0。地图显示的 100 分是用 100 减去扣分换算的。',
      'It passed, with 0 penalty points on the county’s record. The 100 on the map is 100 minus those points.')
  }))
};
