/**
 * assessmentSkills.js — the built-in skills checklist for progress reports
 * ─────────────────────────────────────────────────────────────────────
 * Three skills for every age group in every learning area (the same eight
 * areas as Lesson Plans), worded as what a child can do, so a rating reads as
 * a sentence on the report card: "Recognises and names basic colours —
 * Achieved". Built on NCF 2022's Foundational Stage competencies, kept short.
 *
 * Read-only. A school hides the ones it does not use and adds its own
 * (assessmentService.js). Ids are stable: reports store them, so a wording
 * fix is fine but an id must never be reused for a different skill.
 */

// [area, ageGroup, [skill, skill, skill]]
const TABLE = [
  ["language", "playgroup", [
    "Responds to own name and simple instructions",
    "Names familiar objects, people and animals",
    "Joins in with rhymes and songs",
  ]],
  ["language", "nursery", [
    "Speaks in short sentences of three to four words",
    "Listens to a short story and answers simple questions",
    "Recognises own name in print",
  ]],
  ["language", "junior_kg", [
    "Recognises letters and their sounds",
    "Retells a familiar story in order",
    "Holds a pencil correctly and writes some letters",
  ]],
  ["language", "senior_kg", [
    "Reads simple three-letter words",
    "Writes own name and simple words",
    "Speaks clearly in front of the class",
  ]],

  ["numeracy", "playgroup", [
    "Sorts objects by one feature (colour or size)",
    "Understands big and small",
    "Joins in with number rhymes",
  ]],
  ["numeracy", "nursery", [
    "Counts objects up to 5 touching each one",
    "Recognises circle, square and triangle",
    "Compares more and less",
  ]],
  ["numeracy", "junior_kg", [
    "Counts and recognises numbers up to 20",
    "Copies and continues simple patterns",
    "Uses words for position (in, on, under, behind)",
  ]],
  ["numeracy", "senior_kg", [
    "Recognises and writes numbers up to 50",
    "Adds and takes away small numbers with objects",
    "Compares length, weight and capacity",
  ]],

  ["evs", "playgroup", [
    "Shows curiosity about things around them",
    "Names parts of the body",
    "Recognises familiar animals and their sounds",
  ]],
  ["evs", "nursery", [
    "Names common fruits, vegetables and colours",
    "Talks about family members and their roles",
    "Notices the weather and talks about it",
  ]],
  ["evs", "junior_kg", [
    "Knows the people who help us and what they do",
    "Knows what plants and animals need to live",
    "Follows healthy habits (washing hands, eating well)",
  ]],
  ["evs", "senior_kg", [
    "Asks questions and makes simple predictions",
    "Knows about festivals, places and transport in India",
    "Takes care of the environment (saves water, no litter)",
  ]],

  ["physical", "playgroup", [
    "Walks, runs and climbs steadily",
    "Picks up small objects with finger and thumb",
    "Scribbles with a crayon",
  ]],
  ["physical", "nursery", [
    "Jumps with both feet and balances briefly on one",
    "Throws and catches a large ball",
    "Turns pages and uses a spoon well",
  ]],
  ["physical", "junior_kg", [
    "Hops, skips and climbs with control",
    "Cuts along a line with scissors",
    "Colours within lines",
  ]],
  ["physical", "senior_kg", [
    "Takes part in group games with good balance",
    "Buttons, zips and dresses with little help",
    "Writes and draws with good control",
  ]],

  ["socio_emotional", "playgroup", [
    "Settles into class after parting from the parent",
    "Plays alongside other children",
    "Expresses needs with words or gestures",
  ]],
  ["socio_emotional", "nursery", [
    "Takes turns and shares with help",
    "Follows the class routine",
    "Names simple feelings (happy, sad, angry)",
  ]],
  ["socio_emotional", "junior_kg", [
    "Plays cooperatively in a group",
    "Manages small frustrations with support",
    "Takes care of own belongings",
  ]],
  ["socio_emotional", "senior_kg", [
    "Resolves small disagreements with words",
    "Shows confidence in trying new things",
    "Shows kindness and helps others",
  ]],

  ["creative", "playgroup", [
    "Explores paint, clay and other materials freely",
    "Enjoys pretend play",
    "Recognises some colours",
  ]],
  ["creative", "nursery", [
    "Recognises and names basic colours",
    "Makes simple drawings and says what they show",
    "Uses glue, paper and crayons with care",
  ]],
  ["creative", "junior_kg", [
    "Draws people and objects with some detail",
    "Follows steps to make a simple craft",
    "Takes part in role play and storytelling",
  ]],
  ["creative", "senior_kg", [
    "Plans and makes own art and craft work",
    "Uses colours and shapes with purpose",
    "Shows imagination in play and stories",
  ]],

  ["music", "playgroup", [
    "Moves to music",
    "Joins in with action songs",
    "Enjoys making sounds with instruments",
  ]],
  ["music", "nursery", [
    "Sings familiar songs and rhymes",
    "Claps along to a beat",
    "Follows actions in movement games",
  ]],
  ["music", "junior_kg", [
    "Keeps a steady beat",
    "Plays loud and soft, fast and slow",
    "Remembers words and actions of songs",
  ]],
  ["music", "senior_kg", [
    "Performs songs and dances in a group",
    "Creates simple rhythms",
    "Moves with control and expression",
  ]],

  ["sensory", "playgroup", [
    "Explores sand, water and textures happily",
    "Notices sounds and looks for where they come from",
    "Tries new tastes and textures",
  ]],
  ["sensory", "nursery", [
    "Describes things as soft, hard, rough or smooth",
    "Matches objects by sight and touch",
    "Notices smells and tastes and talks about them",
  ]],
  ["sensory", "junior_kg", [
    "Identifies objects by touch alone",
    "Tells sounds apart (high and low, loud and soft)",
    "Sorts objects by texture, weight or size",
  ]],
  ["sensory", "senior_kg", [
    "Uses the senses to observe and describe in detail",
    "Predicts and tests (sink or float, mix colours)",
    "Concentrates on a task for 10 to 15 minutes",
  ]],
];

const SHORT = { playgroup: "pg", nursery: "nu", junior_kg: "jk", senior_kg: "sk" };

const BUILT_IN_SKILLS = TABLE.flatMap(([area, age, labels]) =>
  labels.map((label, i) => ({ id: `sk-${area}-${SHORT[age]}-${i + 1}`, area, ageGroup: age, label, builtIn: true })));

module.exports = { BUILT_IN_SKILLS };
