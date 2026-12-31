/**
 * homeActivityLibrary.js — built-in activities for families to try at home
 * ─────────────────────────────────────────────────────────────────────
 * Short, with things an Indian home already has. Read-only: a teacher adds one
 * to a week and edits that copy.
 *
 *   ages     lessonPlanService AGE_GROUPS ids
 *   follows  lesson plan library activities this one continues at home
 *   words    words in a week's theme, goals or activity titles that make it fit
 */

const PG = "playgroup", NU = "nursery", JK = "junior_kg", SK = "senior_kg";

const ROWS = [
  // Language & literacy
  ["home-rhyme-bedtime", "Bedtime rhyme", "language", [PG, NU], 10, ["lib-rhyme-circle"], ["rhyme", "poem", "song"],
    "Nothing",
    "Ask your child to sing a rhyme they know from school.\nSing it together with actions.\nStop before the last word of a line and let your child fill it in."],
  ["home-sound-hunt", "Sound hunt around the house", "language", [NU, JK], 10, ["lib-sound-basket"], ["sound", "phonics", "letter", "alphabet"],
    "Things around the house",
    "Pick one sound, such as 'b'.\nWalk around the house and find three things that start with it.\nSay each name slowly together, stretching the first sound."],
  ["home-photo-talk", "Talk about a family photo", "language", [PG, NU, JK], 10, ["lib-picture-talk"], ["family", "picture", "people", "myself", "me"],
    "A family photo, printed or on the phone",
    "Look at the photo together.\nAsk: who is this? What are they doing? Where are we?\nRepeat your child's answer back as a full sentence, in any language you speak at home."],
  ["home-story-retell", "Tell me the story again", "language", [JK, SK], 15, ["lib-story-sequence"], ["story", "book", "sequence", "reading"],
    "A storybook, or a story you know",
    "Read or tell a short story.\nAsk what happened first, what happened next and how it ended.\nLet your child tell the whole story to someone else at home."],
  // Early maths
  ["home-count-katori", "Count the katoris", "numeracy", [PG, NU], 10, ["lib-count-collect"], ["count", "counting", "number", "numbers"],
    "Katoris and spoons",
    "Ask your child to put out one katori for each person.\nCount them together, touching each one.\nAdd one spoon to every katori and count again."],
  ["home-sort-laundry", "Sort the laundry", "numeracy", [PG, NU, JK], 10, [], ["sort", "sorting", "colour", "colours", "color", "size", "match", "clothes"],
    "Clean clothes",
    "Make a pile for each person, or for each colour.\nFind the matching pairs of socks.\nAsk which pile is the biggest and which is the smallest."],
  ["home-shape-search", "Shapes in my home", "numeracy", [NU, JK, SK], 10, [], ["shape", "shapes", "circle", "square", "triangle"],
    "Paper and a crayon",
    "Look for circles, squares and rectangles: a plate, a window, a door.\nDraw each shape you find.\nCount how many of each there are."],
  ["home-kitchen-shop", "Kitchen shop", "numeracy", [JK, SK], 15, [], ["money", "shop", "market", "add", "addition", "number", "numbers"],
    "A few vegetables or packets, and paper slips as money",
    "Set up a small shop and write a price from 1 to 10 for each thing.\nTake turns to be the shopkeeper.\nAdd the prices of two things together on your fingers."],
  // World around us
  ["home-leaf-walk", "Leaf walk", "evs", [PG, NU, JK], 20, [], ["leaf", "leaves", "plant", "plants", "tree", "trees", "nature", "garden", "season", "autumn"],
    "A small bag",
    "Take a short walk and pick up fallen leaves.\nCompare them: big and small, rough and smooth, green and brown.\nPress one inside a book to take to school."],
  ["home-water-plant", "My plant to look after", "evs", [NU, JK, SK], 5, [], ["plant", "plants", "seed", "grow", "growing", "garden", "water", "monsoon"],
    "A plant, or a few moong seeds on wet cotton",
    "Let your child water the plant or seeds each day.\nLook closely and ask what has changed.\nDraw it on the first day and again after a week."],
  ["home-animal-sounds", "Who says that?", "evs", [PG, NU], 10, [], ["animal", "animals", "farm", "pet", "pets", "jungle", "bird", "birds", "wild"],
    "Nothing",
    "Make an animal sound and let your child guess the animal.\nSwap over.\nMove like the animal: hop, stomp or fly across the room."],
  ["home-helpers", "Thank a helper", "evs", [NU, JK, SK], 15, [], ["helper", "helpers", "community", "job", "jobs", "people", "doctor", "police"],
    "Paper and crayons",
    "Talk about the people who help your family, such as the milkman, the guard or the doctor.\nPick one and talk about what they do.\nMake them a thank-you card and give it together."],
  // Physical & motor
  ["home-pillow-path", "Pillow path", "physical", [PG, NU, JK], 15, [], ["balance", "jump", "movement", "exercise", "body", "obstacle", "sports"],
    "Pillows and a dupatta",
    "Lay pillows on the floor as stepping stones, away from hard edges.\nStep from one to the next, then walk along the dupatta like a tightrope.\nStay close and hold hands if needed."],
  ["home-roll-roti", "Roll a small roti", "physical", [NU, JK, SK], 15, [], ["dough", "clay", "food", "cooking", "healthy", "motor", "kitchen"],
    "A little atta dough, a small rolling pin",
    "Wash hands together.\nLet your child knead, roll and press a small ball of dough.\nMake shapes or the first letter of their name. An adult does all the cooking."],
  ["home-peg-line", "Clothes peg helper", "physical", [NU, JK], 10, [], ["motor", "grip", "writing", "fingers", "pre-writing"],
    "A few clothes pegs and small clothes",
    "Show your child how to press a peg open.\nHang up handkerchiefs and socks on a low string.\nCount the pegs as you use them."],
  ["home-ball-roll", "Roll and catch", "physical", [PG, NU], 10, [], ["ball", "play", "catch", "throw", "sports", "movement"],
    "A soft ball or a pair of rolled socks",
    "Sit facing each other with legs apart and roll the ball back and forth.\nMove a little further away.\nStand up and try a gentle throw and catch."],
  // Social & emotional
  ["home-feeling-faces", "Feeling faces", "socio_emotional", [PG, NU, JK], 10, [], ["feeling", "feelings", "emotion", "emotions", "happy", "sad", "myself", "me"],
    "A mirror",
    "Make a happy, a sad, an angry and a surprised face in the mirror.\nTake turns to guess the feeling.\nTalk about one thing that made each of you happy today."],
  ["home-my-job", "My job at home", "socio_emotional", [PG, NU, JK, SK], 10, [], ["help", "helping", "family", "responsibility", "kindness", "sharing", "manners"],
    "Nothing",
    "Choose one small job together, such as putting shoes away or folding napkins.\nDo it together the first time.\nLet your child do it every day this week and thank them for it."],
  ["home-call-family", "Call someone we love", "socio_emotional", [PG, NU, JK, SK], 10, [], ["family", "grandparents", "friend", "friends", "love", "festival"],
    "A phone",
    "Call a grandparent, cousin or friend.\nLet your child tell them one thing they did at school.\nHelp them ask a question back."],
  ["home-turns-game", "Taking turns", "socio_emotional", [NU, JK, SK], 15, [], ["turn", "turns", "sharing", "share", "friend", "friends", "game", "rules"],
    "Any simple game, such as snakes and ladders or carrom",
    "Agree on the rules before you start.\nSay 'my turn' and 'your turn' as you play.\nCheer for each other, whoever wins."],
  // Art & craft
  ["home-veg-print", "Vegetable printing", "creative", [PG, NU, JK], 20, [], ["paint", "print", "printing", "colour", "colours", "color", "vegetable", "vegetables", "art"],
    "Cut bhindi, potato or onion; paint or haldi mixed with water; paper",
    "An adult cuts the vegetables.\nDip the cut side in paint and press it on paper.\nTalk about the pattern each one makes."],
  ["home-newspaper-collage", "Newspaper collage", "creative", [NU, JK, SK], 20, [], ["collage", "craft", "paper", "tear", "art", "picture"],
    "Old newspaper, glue, paper",
    "Tear the newspaper into small pieces.\nDraw a big, simple shape: a fish, a house or a mango.\nStick the pieces inside the shape."],
  ["home-rangoli", "Mini rangoli", "creative", [NU, JK, SK], 20, [], ["rangoli", "festival", "diwali", "pattern", "patterns", "colour", "colours", "celebration"],
    "Coloured rice, petals or chalk, and a tray",
    "Draw a simple design on the tray.\nFill each part with a different colour.\nMake one side match the other."],
  ["home-draw-day", "Draw my day", "creative", [JK, SK], 15, [], ["draw", "drawing", "day", "routine", "family", "me", "myself"],
    "Paper and crayons",
    "Ask what the best part of today was.\nLet your child draw it in their own way.\nWrite their words under the picture as they tell you about it."],
  // Music & movement
  ["home-kitchen-band", "Kitchen band", "music", [PG, NU, JK], 10, ["lib-rhythm-instruments"], ["music", "rhythm", "beat", "instrument", "instruments", "sound"],
    "Steel bowls and wooden spoons",
    "Tap a slow beat and let your child copy it.\nPlay loud, then very soft.\nPlay along to a favourite song."],
  ["home-freeze-dance", "Family freeze dance", "music", [PG, NU, JK, SK], 10, ["lib-freeze-dance"], ["dance", "movement", "music", "action"],
    "Music on a phone",
    "Everyone dances while the music plays.\nWhen it stops, freeze like a statue.\nLet your child be the one who stops the music."],
  ["home-action-song", "Teach us your action song", "music", [PG, NU], 10, ["lib-action-songs"], ["song", "action", "body", "music"],
    "Nothing",
    "Ask your child to be the teacher and show you an action song from school.\nCopy every action.\nSing it once in a whisper and once in a big voice."],
  ["home-lullaby", "A song from our family", "music", [PG, NU, JK, SK], 10, [], ["song", "family", "music", "culture", "tradition", "language"],
    "Nothing",
    "Sing a song you heard when you were small.\nTell your child who sang it to you.\nLearn one line together."],
  // Sensory play
  ["home-feely-bag", "Mystery bag", "sensory", [PG, NU, JK], 10, ["lib-feely-bag"], ["touch", "texture", "senses", "sense", "feel"],
    "A cloth bag; a spoon, sponge, brush and ball",
    "Put one thing in the bag without showing it.\nYour child feels it and describes it: soft, hard, smooth, rough.\nGuess, then take it out and check."],
  ["home-bath-float", "Sink or float at bath time", "sensory", [PG, NU, JK, SK], 10, ["lib-water-play"], ["water", "sink", "float", "science", "monsoon"],
    "A bucket of water; a steel spoon, leaf, plastic cup and lid",
    "Ask whether each thing will sink or float.\nPut it in and watch.\nStay with your child all the time near water, and empty the bucket when you finish."],
  ["home-smell-spices", "Smell and tell", "sensory", [NU, JK, SK], 10, [], ["smell", "senses", "sense", "food", "spice", "kitchen", "healthy", "taste"],
    "Elaichi, jeera, a lemon, soap",
    "Let your child smell each thing with eyes closed.\nAsk whether they like it and what it reminds them of.\nSee which ones they can name."],
  ["home-atta-writing", "Finger writing in atta", "sensory", [PG, NU, JK], 10, ["lib-sand-tray"], ["sand", "writing", "pre-writing", "letter", "line", "lines", "trace", "texture"],
    "A plate with a thin layer of atta or sooji",
    "Draw a line, a circle or a letter with your finger.\nLet your child copy it.\nShake the plate to start again."],
];

const HOME_LIBRARY = ROWS.map(([id, title, learningArea, ageGroups, durationMins, follows, words, materials, steps]) => ({
  id, title, learningArea, ageGroups, durationMins, follows, words, materials, steps,
}));

module.exports = { HOME_LIBRARY };
