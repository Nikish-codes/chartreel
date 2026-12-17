// Built-in SAMPLE datasets. All numbers are made up for demonstration only.

export interface Sample {
  id: string;
  name: string;
  note: string;
  title: string;
  subtitle: string;
  source: string;
  prefix?: string;
  suffix?: string;
  csv: string;
}

export const SAMPLES: Sample[] = [
  {
    id: 'languages',
    name: 'Favourite languages (bar race)',
    note: 'Made-up survey votes, 2016–2026',
    title: 'Favourite programming language',
    subtitle: 'Votes in an imaginary yearly dev survey',
    source: 'Sample data: fictional numbers for demo purposes',
    csv: `Language,2016,2017,2018,2019,2020,2021,2022,2023,2024,2025,2026
Python,420,510,640,760,900,1010,1120,1210,1290,1350,1400
JavaScript,880,920,960,980,990,1000,1010,1005,1000,990,985
TypeScript,60,120,210,330,470,610,740,860,960,1060,1150
Java,790,760,720,690,650,620,590,560,540,520,500
Rust,20,45,80,130,190,260,340,430,520,620,730
Go,90,140,200,260,320,370,410,450,480,505,530
C#,410,420,430,440,450,455,460,465,470,470,468
Kotlin,30,90,160,220,270,300,320,335,345,350,352
Swift,240,250,255,250,245,240,236,232,228,224,220
PHP,520,480,440,400,360,330,300,280,262,248,236
Ruby,300,270,240,210,185,165,150,138,128,120,112
Zig,0,0,2,5,10,20,36,60,95,140,190`,
  },
  {
    id: 'downloads',
    name: 'Monthly app downloads (line)',
    note: 'Three fictional apps over 18 months',
    title: 'Monthly app downloads',
    subtitle: 'Three imaginary apps, Jul 2025 – Dec 2026',
    source: 'Sample data: fictional apps and numbers',
    csv: `Month,App Alpha,App Beta,App Gamma
Jul 2025,12000,30000,4000
Aug 2025,15500,31000,5200
Sep 2025,19000,30500,7100
Oct 2025,24000,31800,9800
Nov 2025,27500,32500,14000
Dec 2025,36000,35000,21000
Jan 2026,33000,33800,26500
Feb 2026,35500,33000,31000
Mar 2026,41000,34200,35500
Apr 2026,46000,34800,38000
May 2026,52000,35500,43500
Jun 2026,55000,36000,50000
Jul 2026,61000,35800,58000
Aug 2026,64000,36500,66000
Sep 2026,70500,37000,71500
Oct 2026,76000,37200,78000
Nov 2026,83000,38000,86000
Dec 2026,98000,41000,97500`,
  },
  {
    id: 'cities',
    name: 'City population (bar)',
    note: 'Illustrative, fictional cities',
    title: 'Biggest cities in Imaginaria',
    subtitle: 'Population of a fictional country (illustrative)',
    source: 'Sample data: invented cities and figures',
    csv: `City,Population
Northport,2840000
Lakeside,2310000
Riverton,1975000
Old Harbour,1620000
Sunfield,1380000
Cedar Falls,1105000
Marrowgate,940000
Brightwater,812000
Kestrel Bay,655000
Ashby Cross,498000`,
  },
];
