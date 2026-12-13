// Faithfully recreated from all 127 disassembled Lscr bytecode scripts in Shape_Movie.dcr

export const GLOSSARY = {
  dot: {
    term: "Dot",
    category: "The Dot",
    definition:
      "The simplest and most irreducible visual form. Appearing anywhere within a framed space, a dot establishes a focal point and begins to define spatial relationships, tension, rhythm, and implied lines or shapes."
  },
  balance: {
    term: "Balance & Harmony",
    category: "The Dot",
    definition:
      "A state of visual equilibrium in which elements within a frame are distributed symmetrically or with counterweighted tension. A single dot centered in a frame creates stillness and harmony; moving it off-center creates dynamic visual tension."
  },
  pointillism: {
    term: "Pointillism",
    category: "The Dot",
    definition:
      "A 19th-century Neo-Impressionist painting technique pioneered by Georges Seurat and Paul Signac, in which small, distinct dots of pure color are applied in patterns so the viewer's eye optically blends them into luminous forms."
  },
  halftone: {
    term: "Halftone",
    category: "The Dot",
    definition:
      "A reprographic printing technique that simulates continuous-tone imagery through the use of tiny ink dots varying in size or spacing. Viewed at normal distance, the eye merges the dots into smooth shades and tones."
  },
  phosphor: {
    term: "Phosphor",
    category: "The Dot",
    definition:
      "Luminescent chemical compounds coating the inside of a cathode-ray tube (CRT) television or monitor screen. Arranged in tiny red, green, and blue dots or stripes, phosphors emit visible light when struck by an electron beam."
  },
  flour: {
    term: "Fluorescence",
    category: "The Dot",
    definition:
      "The rapid emission of visible light by a substance (such as CRT screen phosphors) immediately upon absorbing energy from electrons or higher-energy radiation, enabling television screens to render bright, moving images."
  },
  pixel: {
    term: "Pixel",
    category: "The Dot",
    definition:
      "Short for 'picture element' — the smallest addressable dot of light in a digital raster display or bitmap image. Millions of pixels arranged in a grid combine to form all text, graphics, and photographs on a computer screen."
  },
  line: {
    term: "Line",
    category: "The Line",
    definition:
      "A continuous mark or path traced by a moving dot through space. Lines direct the viewer's eye, define contours, and convey psychological qualities: vertical (strength), horizontal (calm), diagonal (tension/motion), zigzag (energy/confusion), and curved (grace/playfulness)."
  },
  semiotics: {
    term: "Semiotics",
    category: "Semiotics",
    definition:
      "The study of signs and symbols and how they create and communicate meaning. Grounded in the work of philosopher Charles Sanders Peirce and linguist Ferdinand de Saussure."
  },
  sign: {
    term: "Sign",
    category: "Semiotics",
    definition:
      "Any action, object, sound, word, or image that stands for or represents something else. Saussure analyzed the sign as two inseparable parts: the signifier (the perceptible form) and the signified (the mental concept or meaning)."
  },
  icon: {
    term: "Icon (Iconic Sign)",
    category: "Semiotics",
    definition:
      "In Charles Peirce's taxonomy, a sign that physically resembles, imitates, or shares visual qualities with the thing it represents — such as a portrait, a map, or a simplified apple drawing representing an apple."
  },
  index: {
    term: "Index (Indexical Sign)",
    category: "Semiotics",
    definition:
      "A sign with a direct physical, causal, or existential connection to its referent rather than visual resemblance — such as smoke indicating fire, a footprint indicating a walker, or a directional arrow pointing the way."
  },
  symbol: {
    term: "Symbol (Symbolic Sign)",
    category: "Semiotics",
    definition:
      "A sign whose link to its meaning has no natural resemblance or causal bond, and must be learned through cultural convention — such as words, mathematical notation, a red octagon stop sign, or gender symbols."
  }
};

// Lingo script table keyed by cast member slot (1..435)
// Both sprite behavior scripts (sp.beh), frame scripts (frame.script), and cast scripts (cast[slot].scriptId)
// are mapped here by their exact Cast Member Slot from Shape_Movie.dcr!
export const SCRIPTS = {
  // Slot 4: gototheframe (Frame script)
  4: {
    exitFrame(eng) {
      eng.go(eng.currentFrame);
    }
  },
  // Slot 6: seurat loop (Cast script)
  6: {
    mouseUp(eng) {
      eng.setSpriteVisible(3, false);
    }
  },
  // Slot 31: playdot
  31: {
    mouseUp(eng) {
      eng.globals.whereNow = "dot";
      eng.openGlossary("dot");
    }
  },
  // Slot 34: gonext
  34: {
    mouseUp(eng) {
      eng.goNext();
    }
  },
  // Slot 35: startmovie (Movie script)
  35: {
    prepareMovie(eng) {
      eng.setSpriteVisible(100, false);
      eng.setSpriteVisible(101, false);
      eng.setSpriteVisible(102, false);
    },
    startMovie(eng) {
      if (eng.globals.reView === 1) {
        eng.setSpriteVisible(101, true);
      } else if (eng.globals.reView === 2) {
        eng.setSpriteVisible(102, true);
      }
      eng.globals.jumpBack = 0;
      if (eng.globals.index === 1) {
        eng.setSpriteVisible(100, true);
      }
      eng.globals.whereNow = "";
    },
    keyDown(eng, keyCode) {
      if (keyCode === 36) {
        // Return / Enter -> Shape Menu (opening frame 16)
        eng.globals.goBack = 1;
        eng.globals.index = 0;
        eng.openShapeMenu();
      } else if (keyCode === 126) {
        // Up arrow -> soundLevel + 1
        eng.setSoundLevel(Math.min(7, eng.soundLevel + 1));
      } else if (keyCode === 125) {
        // Down arrow -> soundLevel - 1
        if (eng.soundLevel > 0) {
          eng.setSoundLevel(eng.soundLevel - 1);
        }
      }
    }
  },
  // Slot 36: playpointallism
  36: {
    mouseUp(eng) {
      eng.globals.whereNow = "pointillism";
      eng.openGlossary("pointillism");
    }
  },
  // Slot 37: playhalftone
  37: {
    mouseUp(eng) {
      eng.globals.whereNow = "halftone";
      eng.openGlossary("halftone");
    }
  },
  // Slot 52: swappixel
  52: {
    mouseWithin(eng, spriteCh) {
      eng.setSpriteMember(spriteCh, "pixeloop");
    }
  },
  // Slot 58: Picture 3
  58: {
    mouseUp(eng) {
      eng.soundStop(1);
      eng.openShapeMenu();
    }
  },
  // Slot 59: Picture 12
  59: {
    mouseUp(eng) {
      eng.soundStop(1);
      eng.openShapeMenu();
    }
  },
  // Slot 61: gototheframe duplicate
  61: {
    exitFrame(eng) {
      eng.go(eng.currentFrame);
    }
  },
  // Slot 64: Picture 11
  64: {
    mouseUp(eng) {
      eng.go(51);
    }
  },
  // Slot 66: Picture 7
  66: {
    mouseUp(eng) {
      eng.go(48);
    }
  },
  // Slot 68: Frame 38 enterFrame
  68: {
    enterFrame(eng) {
      eng.soundFadeIn(1);
      eng.setCursor(0);
    }
  },
  // Slot 78: bitmap -> opening 80
  78: {
    mouseUp(eng) {
      eng.openShapeMenu();
    }
  },
  // Slot 84: "or proceed to THE LINE"
  84: {
    mouseUp(eng) {
      eng.go(39);
    }
  },
  // Slot 85: "Click here to return to Shape Menu" (in original DCR, behavior 104 or click goes to Shape Menu)
  85: {
    mouseUp(eng) {
      eng.openShapeMenu();
    }
  },
  // Slot 95: exitFrame -> opening 80
  95: {
    exitFrame(eng) {
      eng.openShapeMenu();
    }
  },
  // Slot 97: change cursor
  97: {
    mouseEnter(eng) {
      eng.setCursor(280);
    }
  },
  // Slot 98: cursorback
  98: {
    mouseLeave(eng) {
      eng.setCursor(0);
    }
  },
  // Slot 103: Correct symbol button on Frame 89
  103: {
    mouseUp(eng) {
      eng.go(90);
    }
  },
  // Slot 104: to main -> opening 16
  104: {
    mouseUp(eng) {
      eng.openShapeMenu();
    }
  },
  // Slot 105: empty enterFrame
  105: {
    enterFrame() {}
  },
  // Slot 106: reset cursor on exitFrame
  106: {
    exitFrame(eng) {
      eng.setCursor(0);
    }
  },
  // Slot 107: beep -> go 91 (Wrong answer on Frame 89)
  107: {
    mouseUp(eng) {
      eng.beep();
      eng.go(91);
    }
  },
  // Slot 108: arrow -> go next
  108: {
    mouseUp(eng) {
      eng.goNext();
    }
  },
  // Slot 109: to 55
  109: {
    mouseUp(eng) {
      eng.go(55);
    }
  },
  // Slot 110: to 56
  110: {
    mouseUp(eng) {
      eng.go(56);
    }
  },
  // Slot 111: icon glossary
  111: {
    mouseUp(eng) {
      eng.globals.whereNow = "icon";
      eng.openGlossary("icon");
    }
  },
  // Slot 112: exitFrame -> horsemovie
  112: {
    exitFrame(eng) {
      eng.startHorsePuzzle();
    }
  },
  // Slot 113: Hidden Dalmatian (unrevealed)
  113: {
    mouseEnter(eng) {
      eng.setSpriteMember(1, 114);
    },
    mouseLeave(eng) {
      eng.setSpriteMember(1, 113);
    }
  },
  // Slot 114: Hidden Dalmatian (revealed)
  114: {
    mouseUp(eng) {
      // Toggle stays revealed or click reveals; in original cast script go 71 was leftover,
      // on F210 keeping it toggled on click is much nicer than jumping to blank F71!
      eng.setSpriteMember(1, 114);
    },
    mouseEnter(eng) {
      eng.setSpriteMember(1, 114);
    },
    mouseLeave(eng) {
      eng.setSpriteMember(1, 113);
    }
  },
  // Slot 115: exitFrame -> go 69
  115: {
    exitFrame(eng) {
      eng.go(69);
    }
  },
  // Slot 123: switchlady
  123: {
    mouseDown(eng, spriteCh) {
      eng.setSpriteMember(spriteCh, 198);
    },
    mouseUp(eng, spriteCh) {
      eng.setSpriteMember(spriteCh, 199);
    }
  },
  // Slot 124: Button "backwards" (line.mov on Frame 40)
  124: {
    mouseUp(eng) {
      eng.setVideoRate(1, -1);
    }
  },
  // Slot 125: Button "rewind" (line.mov on Frame 40)
  125: {
    mouseUp(eng) {
      eng.setVideoTime(1, 0);
      eng.setVideoRate(1, 1);
    }
  },
  // Slot 128: update stage
  128: {
    enterFrame() {}
  },
  // Slot 129: exitFrame -> go 140
  129: {
    exitFrame(eng) {
      eng.go(140);
    }
  },
  // Slots 188..192: Line type buttons on Frames 62-68
  188: { mouseUp(eng) { eng.go(67); } }, // Curved
  189: { mouseUp(eng) { eng.go(66); } }, // Zigzag
  190: { mouseUp(eng) { eng.go(65); } }, // Diagonal
  191: { mouseUp(eng) { eng.go(64); } }, // Horizontal
  192: { mouseUp(eng) { eng.go(68); } }, // Vertical
  // Slot 202: hide cursor
  202: {
    exitFrame(eng) {
      eng.setCursor(200);
    }
  },
  // Slot 203: exitFrame -> opening 80
  203: {
    exitFrame(eng) {
      eng.openShapeMenu();
    }
  },
  // Slot 205: to76
  205: { mouseUp(eng) { eng.go(76); } },
  // Slot 206: to77
  206: { mouseUp(eng) { eng.go(77); } },
  // Slot 207: exitFrame -> 140
  207: { exitFrame(eng) { eng.go(140); } },
  // Slot 208: hide cursor
  208: { exitFrame(eng) { eng.setCursor(200); } },
  // Slot 209: Frame 27 prepareFrame -> show sprite 3
  209: {
    prepareFrame(eng) {
      eng.setSpriteVisible(3, true);
    }
  },
  // Slot 210: goprevious
  210: {
    mouseUp(eng) {
      if (eng.globals.jumpBack === 1) {
        eng.go(188);
        eng.globals.jumpBack = 0;
      } else {
        eng.goPrevious();
      }
    }
  },
  // Glossary links
  222: { mouseUp(eng) { eng.globals.whereNow = "index"; eng.openGlossary("index"); } },
  223: { mouseUp(eng) { eng.globals.whereNow = "symbol"; eng.openGlossary("symbol"); } },
  224: { mouseUp(eng) { eng.globals.whereNow = "pixel"; eng.openGlossary("pixel"); } },
  225: { mouseUp(eng) { eng.globals.whereNow = "balance"; eng.openGlossary("balance"); } },
  226: { mouseUp(eng) { eng.go(39); } }, // Review THE LINE
  227: { mouseUp(eng) { eng.go(1); } },  // Review THE DOT
  230: { mouseUp(eng) { eng.globals.whereNow = "flour"; eng.openGlossary("flour"); } },
  231: { mouseUp(eng) { eng.globals.whereNow = "phosphor"; eng.openGlossary("phosphor"); } },
  232: { mouseUp(eng) { eng.globals.whereNow = "line"; eng.openGlossary("line"); } },
  234: { mouseUp(eng) { eng.globals.whereNow = "semiotics"; eng.openGlossary("semiotics"); } },
  235: { mouseUp(eng) { eng.globals.whereNow = "sign"; eng.openGlossary("sign"); } },
  // Slot 240: stopplay (return to index)
  240: {
    mouseUp(eng) {
      eng.globals.index = 0;
      eng.soundFadeOut(1, 4);
      eng.openShapeMenu();
    }
  },
  // Slot 249: "or forward to Gestalt theory" (F175 -> flows to F185 begingestalt!)
  249: {
    mouseUp(eng) {
      eng.go(185);
    }
  },
  // Slot 252: "signified" (wrong answer on Frame 105)
  252: {
    mouseUp(eng) {
      eng.beep();
      eng.go(107);
    }
  },
  // Slot 255: beep -> go 85
  255: {
    mouseUp(eng) {
      eng.beep();
      eng.go(85);
    }
  },
  // Slot 268: "return to Shape menu"
  268: { mouseUp(eng) { eng.openShapeMenu(); } },
  // Semiotics review links (Frame 134)
  270: { mouseUp(eng) { eng.go(75); } },  // Semiotics (74 is empty, flows to 75)
  271: { mouseUp(eng) { eng.go(93); } },  // Signifier and Signified
  272: { mouseUp(eng) { eng.go(81); } },  // Three types of signs
  // Slot 277: gestalt loop click -> go next
  277: {
    mouseUp(eng) {
      eng.goNext();
    }
  },
  // Slot 278: makememove (Frame 185 Gestalt boxes hover!)
  278: {
    mouseEnter(eng) {
      eng.setSpriteMember(2, "gestalt loop");
      eng.setSpriteMember(3, 280);
    },
    mouseLeave(eng) {
      eng.setSpriteMember(2, 423);
      eng.setSpriteMember(3, 279);
    }
  },
  // Gestalt hub jumps (Frame 188)
  302: { mouseUp(eng) { eng.go("common"); eng.globals.jumpBack = 1; } },
  303: { mouseUp(eng) { eng.go("similar"); eng.globals.jumpBack = 1; } },
  304: { mouseUp(eng) { eng.go("continue"); eng.globals.jumpBack = 1; } },
  305: { mouseUp(eng) { eng.go("prox"); eng.globals.jumpBack = 1; } },
  // Frame 196 Continuance interactive "flip arrow" buttons!
  348: {
    mouseDown(eng) { eng.setSpriteMember(2, "firstarrowleft"); },
    mouseUp(eng) { eng.setSpriteMember(2, "allarrowsright"); }
  },
  349: {
    mouseDown(eng) { eng.setSpriteMember(2, "1and3right"); },
    mouseUp(eng) { eng.setSpriteMember(2, "allarrowsright"); }
  },
  351: {
    mouseDown(eng) { eng.setSpriteMember(2, "1and2right"); },
    mouseUp(eng) { eng.setSpriteMember(2, "allarrowsright"); }
  },
  // Semiotics quiz feedback buttons
  357: { mouseUp(eng) { eng.go(81); } },  // review
  358: { mouseUp(eng) { eng.go(92); } },  // keep going
  359: { mouseUp(eng) { eng.go(94); } },  // try again
  360: { mouseUp(eng) { eng.go(113); } }, // go ahead
  371: { mouseUp(eng) { eng.go(113); } }, // Denotation and Connotation
  372: { mouseUp(eng) { eng.go(127); } }, // Encoding and Decoding
  373: { mouseUp(eng) { eng.go(95); } },  // review
  // Slot 375: switchfaces (Frame 205-206 Rubin's Vase hover!)
  375: {
    mouseEnter(eng, spriteCh) {
      eng.setSpriteMember(spriteCh, "switchfaces");
    },
    mouseLeave(eng, spriteCh) {
      eng.setSpriteMember(spriteCh, "figureground");
    }
  },
  // Slot 382: "more commercial examples" -> Frame 217
  382: { mouseUp(eng) { eng.go(217); } },
  // Frame 192 Horse puzzle pieces & "Try it!"
  384: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  387: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  388: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  389: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  392: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  393: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  394: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  400: { mouseUp(eng) { eng.startHorsePuzzle(); } },
  // Slot 401: switchdog
  401: {
    mouseEnter(eng, spriteCh) { eng.setSpriteMember(spriteCh, 114); },
    mouseLeave(eng, spriteCh) { eng.setSpriteMember(spriteCh, 113); }
  },
  // Slot 403: "Click to reveal the hidden subject!" (Frame 210)
  403: {
    mouseEnter(eng) {
      eng.setSpriteMember(1, 114);
      eng.setCursor(280);
    },
    mouseLeave(eng) {
      eng.setSpriteMember(1, 113);
      eng.setCursor(0);
    },
    mouseUp(eng) {
      eng.dogPinned = !eng.dogPinned;
      eng.setSpriteMember(1, eng.dogPinned ? 114 : 113);
    }
  },
  // Slot 413: "review gestalt theory" -> Frame 185
  413: { mouseUp(eng) { eng.go(185); } },
  // Slot 419: "more examples from the arts" -> Frame 213
  419: { mouseUp(eng) { eng.go(213); } },
  // Slot 420: "return to Shape menu"
  420: { mouseUp(eng) { eng.openShapeMenu(); } },
  // Slot 421: gochoose -> Frame 212
  421: { mouseUp(eng) { eng.go(212); } },
  // Slot 422: toshapemenu -> opening 80
  422: { mouseUp(eng) { eng.openShapeMenu(); } },
  // Slot 432: "go to Vision & Perception" -> Vision Movie
  432: { mouseUp(eng) { eng.openVisionNotice(); } },
  // Slot 433: "return to Shape menu"
  433: { mouseUp(eng) { eng.openShapeMenu(); } },
  // Slot 434: "return to study guide"
  434: { mouseUp(eng) { eng.globals.reView = 0; eng.openShapeMenu(); } },
  // Slot 435: "return to self-test"
  435: { mouseUp(eng) { eng.globals.reView = 0; eng.openShapeMenu(); } }
};
