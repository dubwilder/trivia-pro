// Backup questions, used when live questions can't be loaded.
// Format: "difficulty|question|correct|wrong|wrong|wrong"
// Difficulty runs from 1 (almost everyone knows it) to 10 (expert level).
// The build (tools/check-questions.js) checks every line and the difficulty climb.
const BANK = [
// 1: almost everyone knows it
"1|What color is the sky on a clear day?|Blue|Green|Red|Yellow",
"1|Which farm animal says \"moo\"?|Cow|Sheep|Pig|Horse",
"1|What is frozen water called?|Ice|Steam|Dew|Mist",
"1|How many days are in a week?|7|5|6|8",
"1|What do bees make?|Honey|Silk|Milk|Wool",
// 2
"2|What is the capital of France?|Paris|Lyon|Rome|Madrid",
"2|Which planet is known as the Red Planet?|Mars|Venus|Jupiter|Mercury",
"2|How many sides does a hexagon have?|6|5|7|8",
"2|How many legs does a spider have?|8|6|10|12",
"2|In which direction does the Sun rise?|East|West|North|South",
// 3
"3|What is the largest ocean on Earth?|Pacific|Atlantic|Indian|Arctic",
"3|How many days are in a leap year?|366|364|365|367",
"3|Which animal is the tallest living land animal?|Giraffe|Elephant|Camel|Moose",
"3|What is the chemical formula for water?|H2O|CO2|O2|NaCl",
"3|What is the official language of Brazil?|Portuguese|Spanish|French|English",
// 4
"4|Who wrote 'Romeo and Juliet'?|William Shakespeare|Charles Dickens|Jane Austen|Mark Twain",
"4|Who painted the Mona Lisa?|Leonardo da Vinci|Michelangelo|Raphael|Rembrandt",
"4|What is the largest planet in our solar system?|Jupiter|Saturn|Neptune|Uranus",
"4|What gas do plants mainly absorb for photosynthesis?|Carbon dioxide|Oxygen|Nitrogen|Hydrogen",
"4|Which is the smallest prime number?|2|0|1|3",
// 5
"5|What is the capital of Australia?|Canberra|Sydney|Melbourne|Perth",
"5|What is the capital of Canada?|Ottawa|Toronto|Vancouver|Montreal",
"5|In what year did humans first walk on the Moon?|1969|1959|1965|1972",
"5|What is the chemical symbol for gold?|Au|Ag|Gd|Go",
"5|Which country gifted the Statue of Liberty to the United States?|France|Britain|Spain|Italy",
// 6
"6|In which year did the Berlin Wall fall?|1989|1985|1991|1993",
"6|How many bones are in a typical adult human body?|206|186|226|246",
"6|What is the hardest natural mineral?|Diamond|Corundum|Topaz|Quartz",
"6|Which is the longest bone in the human body?|Femur|Tibia|Humerus|Fibula",
"6|What is the smallest planet in our solar system?|Mercury|Mars|Venus|Earth",
// 7
"7|Who was the first woman to win a Nobel Prize?|Marie Curie|Jane Addams|Dorothy Hodgkin|Pearl S. Buck",
"7|What is the deepest known ocean trench?|Mariana Trench|Tonga Trench|Java Trench|Puerto Rico Trench",
"7|What is the capital of Turkey?|Ankara|Istanbul|Izmir|Antalya",
"7|Who was the first emperor of Rome?|Augustus|Julius Caesar|Nero|Tiberius",
"7|Which language has the most native speakers worldwide?|Mandarin Chinese|Spanish|English|Hindi",
// 8
"8|In which year was Magna Carta first sealed?|1215|1066|1314|1415",
"8|Who wrote 'One Hundred Years of Solitude'?|Gabriel García Márquez|Jorge Luis Borges|Mario Vargas Llosa|Pablo Neruda",
"8|Which composer wrote 'The Rite of Spring'?|Igor Stravinsky|Sergei Prokofiev|Claude Debussy|Maurice Ravel",
"8|Which element has the atomic number 26?|Iron|Copper|Nickel|Cobalt",
"8|What is the capital of Mongolia?|Ulaanbaatar|Astana|Bishkek|Tashkent",
// 9
"9|Which treaty of 1648 ended the Thirty Years' War?|Peace of Westphalia|Treaty of Utrecht|Treaty of Versailles|Treaty of Tordesillas",
"9|What is the capital of Burkina Faso?|Ouagadougou|Bamako|Niamey|Lomé",
"9|Which scientist formulated the uncertainty principle?|Werner Heisenberg|Niels Bohr|Erwin Schrödinger|Max Planck",
"9|What is the largest moon of Saturn?|Titan|Enceladus|Rhea|Iapetus",
"9|In which year did Constantinople fall to the Ottomans?|1453|1415|1492|1389",
// 10: expert level
"10|Which element has the chemical symbol W?|Tungsten|Vanadium|Xenon|Titanium",
"10|What is the capital of Bhutan?|Thimphu|Kathmandu|Paro|Dhaka",
"10|With Robert Wilson, who discovered the cosmic microwave background in 1964?|Arno Penzias|George Gamow|Robert Dicke|Ralph Alpher",
"10|Counting overseas territories, which country spans the most time zones?|France|Russia|United States|United Kingdom",
"10|Which mathematician published the proof of Fermat's Last Theorem in 1995?|Andrew Wiles|Terence Tao|Grigori Perelman|John Nash"
];
