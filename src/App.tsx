import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Flag,
  Heart,
  Search,
  Shuffle,
  Star,
} from 'lucide-react';
import './App.css';

type StudyMode = 'browse' | 'quiz' | 'spaced';

type Card = {
  id: string;
  front: string;
  back: string;
  favorite?: boolean;
  flagged?: boolean;
  createdAt?: number;
};

type Deck = {
  id: string;
  title: string;
  bookTitle?: string;
  chapterTitle?: string;
  cards: Card[];
};

type CardStat = {
  interval: number;
  due: number;
  ease: number;
  reps: number;
  lapses: number;
  streak: number;
};

type Stats = Record<string, Record<string, CardStat>>;

type CardMeta = {
  favorite?: boolean;
  flagged?: boolean;
};

type CardMetaByDeck = Record<string, Record<string, CardMeta>>;

type SavedState = {
  stats: Stats;
  cardMeta: CardMetaByDeck;
};

const STORAGE_KEY = 'flashcard-study-state-v1';

function normalizeDeck(deck: Deck): Deck {
  const bookTitle = deck.bookTitle?.trim() || 'Unsorted Book';
  const chapterTitle =
    deck.chapterTitle?.trim() || deck.title?.trim() || 'Untitled Chapter';

  return {
    ...deck,
    id: deck.id?.trim() || crypto.randomUUID(),
    title: deck.title?.trim() || chapterTitle,
    bookTitle,
    chapterTitle,
    cards: Array.isArray(deck.cards)
      ? deck.cards.map((card) => ({
          ...card,
          id: card.id?.trim() || crypto.randomUUID(),
          front: card.front ?? '',
          back: card.back ?? '',
        }))
      : [],
  };
}

const modules = import.meta.glob('./data/**/*.json', { eager: true });

const SOURCE_DECKS: Deck[] = Object.values(modules).map((mod: any) =>
  normalizeDeck(mod.default)
);

function loadSavedState(): SavedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { stats: {}, cardMeta: {} };
    }

    const parsed = JSON.parse(raw) as Partial<SavedState>;
    return {
      stats: parsed.stats ?? {},
      cardMeta: parsed.cardMeta ?? {},
    };
  } catch {
    return { stats: {}, cardMeta: {} };
  }
}

function saveSavedState(state: SavedState) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function makeStat(): CardStat {
  return {
    interval: 0,
    due: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    streak: 0,
  };
}

function applyCardMeta(deck: Deck, cardMetaByDeck: CardMetaByDeck): Deck {
  const deckMeta = cardMetaByDeck[deck.id] ?? {};

  return {
    ...deck,
    cards: deck.cards.map((card) => {
      const meta = deckMeta[card.id] ?? {};
      return {
        ...card,
        favorite: !!meta.favorite,
        flagged: !!meta.flagged,
      };
    }),
  };
}

export default function App() {
  const initialSavedState = loadSavedState();

  const [stats, setStats] = useState<Stats>(initialSavedState.stats);
  const [cardMeta, setCardMeta] = useState<CardMetaByDeck>(
    initialSavedState.cardMeta
  );

  const decks = useMemo(
    () => SOURCE_DECKS.map((deck) => applyCardMeta(deck, cardMeta)),
    [cardMeta]
  );

  const [selectedDeckId, setSelectedDeckId] = useState(decks[0]?.id ?? '');
  const [studyMode, setStudyMode] = useState<StudyMode>('browse');
  const [search, setSearch] = useState('');
  const [showBack, setShowBack] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);
  const [quizAnswer, setQuizAnswer] = useState('');
  const [quizFeedback, setQuizFeedback] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [openBooks, setOpenBooks] = useState<Record<string, boolean>>({});
  const [shuffledIds, setShuffledIds] = useState<string[] | null>(null);

  useEffect(() => {
    saveSavedState({ stats, cardMeta });
  }, [stats, cardMeta]);

  useEffect(() => {
    setOpenBooks((prev) => {
      const next = { ...prev };
      for (const deck of decks) {
        const key = deck.bookTitle?.trim() || 'Unsorted Book';
        if (next[key] === undefined) next[key] = true;
      }
      return next;
    });
  }, [decks]);

  const selectedDeck = useMemo(() => {
    return decks.find((d) => d.id === selectedDeckId) ?? decks[0] ?? null;
  }, [decks, selectedDeckId]);

  const deckStats = stats[selectedDeck?.id ?? ''] ?? {};

  const groupedBooks = useMemo(() => {
    const groups = new Map<string, Deck[]>();

    for (const deck of decks) {
      const book = deck.bookTitle?.trim() || 'Unsorted Book';
      if (!groups.has(book)) groups.set(book, []);
      groups.get(book)!.push(deck);
    }

    return Array.from(groups.entries())
      .map(([bookTitle, chapters]) => ({
        bookTitle,
        chapters: chapters.sort((a, b) =>
          (a.chapterTitle || a.title).localeCompare(
            b.chapterTitle || b.title,
            undefined,
            { numeric: true, sensitivity: 'base' }
          )
        ),
      }))
      .sort((a, b) =>
        a.bookTitle.localeCompare(b.bookTitle, undefined, {
          sensitivity: 'base',
        })
      );
  }, [decks]);

  const baseFilteredCards = useMemo(() => {
    if (!selectedDeck) return [];

    let cards = [...selectedDeck.cards];
    const q = search.trim().toLowerCase();

    if (q) {
      cards = cards.filter(
        (card) =>
          card.front.toLowerCase().includes(q) ||
          card.back.toLowerCase().includes(q)
      );
    }

    if (onlyFavorites) {
      cards = cards.filter((card) => card.favorite);
    }

    if (onlyFlagged) {
      cards = cards.filter((card) => card.flagged);
    }

    if (studyMode === 'spaced') {
      const now = Date.now();
      cards.sort((a, b) => {
        const aStat = deckStats[a.id];
        const bStat = deckStats[b.id];

        const aDueGroup = !aStat || aStat.due <= now ? 0 : 1;
        const bDueGroup = !bStat || bStat.due <= now ? 0 : 1;

        if (aDueGroup !== bDueGroup) return aDueGroup - bDueGroup;

        const aTime = aStat?.due ?? 0;
        const bTime = bStat?.due ?? 0;
        return aTime - bTime;
      });
    }

    return cards;
  }, [selectedDeck, search, onlyFavorites, onlyFlagged, studyMode, deckStats]);

  const filteredCards = useMemo(() => {
    if (!shuffledIds) return baseFilteredCards;

    const byId = new Map(baseFilteredCards.map((card) => [card.id, card]));
    const ordered = shuffledIds
      .map((id) => byId.get(id))
      .filter((card): card is Card => !!card);

    const remaining = baseFilteredCards.filter(
      (card) => !shuffledIds.includes(card.id)
    );
    return [...ordered, ...remaining];
  }, [baseFilteredCards, shuffledIds]);

  const currentCard = filteredCards[cardIndex] ?? null;

  useEffect(() => {
    setCardIndex(0);
    setShowBack(false);
    setQuizAnswer('');
    setQuizFeedback('');
    setShuffledIds(null);
  }, [selectedDeckId, search, onlyFavorites, onlyFlagged, studyMode]);

  const progress = useMemo(() => {
    if (!selectedDeck) {
      return { total: 0, favorites: 0, flagged: 0, due: 0, learned: 0 };
    }

    const total = selectedDeck.cards.length;
    const favorites = selectedDeck.cards.filter((c) => c.favorite).length;
    const flagged = selectedDeck.cards.filter((c) => c.flagged).length;
    const now = Date.now();

    const due = selectedDeck.cards.filter((c) => {
      const stat = deckStats[c.id];
      return !stat || stat.due <= now;
    }).length;

    const learned = selectedDeck.cards.filter((c) => {
      const stat = deckStats[c.id];
      return !!stat && stat.reps >= 3 && stat.interval >= 3;
    }).length;

    return { total, favorites, flagged, due, learned };
  }, [selectedDeck, deckStats]);

  function toggleBook(bookTitle: string) {
    setOpenBooks((prev) => ({
      ...prev,
      [bookTitle]: !prev[bookTitle],
    }));
  }

  function updateCardMeta(
    cardId: string,
    updater: (current: CardMeta) => CardMeta
  ) {
    if (!selectedDeck) return;

    setCardMeta((prev) => {
      const deckMeta = prev[selectedDeck.id] ?? {};
      const nextCardMeta = updater(deckMeta[cardId] ?? {});
      return {
        ...prev,
        [selectedDeck.id]: {
          ...deckMeta,
          [cardId]: nextCardMeta,
        },
      };
    });
  }

  function toggleFavorite() {
    if (!selectedDeck || !currentCard) return;
    updateCardMeta(currentCard.id, (current) => ({
      ...current,
      favorite: !current.favorite,
    }));
  }

  function toggleFlag() {
    if (!selectedDeck || !currentCard) return;
    updateCardMeta(currentCard.id, (current) => ({
      ...current,
      flagged: !current.flagged,
    }));
  }

  function nextCard() {
    if (!filteredCards.length) return;
    setCardIndex((i) => (i + 1) % filteredCards.length);
    setShowBack(false);
    setQuizAnswer('');
    setQuizFeedback('');
  }

  function prevCard() {
    if (!filteredCards.length) return;
    setCardIndex((i) => (i - 1 + filteredCards.length) % filteredCards.length);
    setShowBack(false);
    setQuizAnswer('');
    setQuizFeedback('');
  }

  function shuffleCards() {
    const ids = [...baseFilteredCards.map((card) => card.id)];
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffledIds(ids);
    setCardIndex(0);
    setShowBack(false);
  }

  function checkQuiz() {
    if (!currentCard) return;

    const correct = currentCard.back.trim().toLowerCase();
    const guess = quizAnswer.trim().toLowerCase();

    const isClose =
      !!guess &&
      (correct.includes(guess) || guess.includes(correct) || guess === correct);

    setQuizFeedback(isClose ? 'Close enough — count it.' : 'Not quite.');
    setShowBack(true);
  }

  function gradeSpaced(quality: 'again' | 'good' | 'easy') {
    if (!selectedDeck || !currentCard) return;

    const existing = deckStats[currentCard.id] ?? makeStat();
    let { interval, ease, reps, lapses, streak } = existing;

    if (quality === 'again') {
      interval = 1;
      ease = Math.max(1.3, ease - 0.2);
      reps += 1;
      lapses += 1;
      streak = 0;
    } else if (quality === 'good') {
      reps += 1;
      streak += 1;

      if (interval <= 0) {
        interval = 1;
      } else if (interval === 1) {
        interval = 3;
      } else {
        interval = Math.round(interval * ease);
      }
    } else {
      reps += 1;
      streak += 1;
      ease = Math.min(3.2, ease + 0.15);

      if (interval <= 0) {
        interval = 2;
      } else if (interval === 1) {
        interval = 4;
      } else {
        interval = Math.round(interval * ease * 1.3);
      }
    }

    const due = Date.now() + interval * 24 * 60 * 60 * 1000;

    setStats((prev) => ({
      ...prev,
      [selectedDeck.id]: {
        ...(prev[selectedDeck.id] ?? {}),
        [currentCard.id]: {
          interval,
          due,
          ease,
          reps,
          lapses,
          streak,
        },
      },
    }));

    nextCard();
  }

  function exportDecks() {
    const data = {
      decks,
      stats,
      cardMeta,
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json',
    });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'flashcard-study-export.json';
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-card">
          <div className="brand-kicker">Flashcard Studio</div>
          <h1>Study App</h1>
          <p>
            Organize flashcards by book and chapter, then study by browse, quiz,
            or spaced repetition.
          </p>
        </div>

        <div className="sidebar-block">
          <div className="sidebar-label">Study mode</div>
          <div className="mode-row">
            <button
              className={
                studyMode === 'browse' ? 'mode-btn active' : 'mode-btn'
              }
              onClick={() => setStudyMode('browse')}
            >
              Browse
            </button>
            <button
              className={studyMode === 'quiz' ? 'mode-btn active' : 'mode-btn'}
              onClick={() => setStudyMode('quiz')}
            >
              Quiz
            </button>
            <button
              className={
                studyMode === 'spaced' ? 'mode-btn active' : 'mode-btn'
              }
              onClick={() => setStudyMode('spaced')}
            >
              Spaced
            </button>
          </div>
        </div>

        <div className="sidebar-block">
          <div className="sidebar-label">Books & chapters</div>

          <div className="book-tree">
            {groupedBooks.map(({ bookTitle, chapters }) => {
              const isOpen = openBooks[bookTitle] ?? true;

              return (
                <div className="book-group" key={bookTitle}>
                  <button
                    className="book-btn"
                    onClick={() => toggleBook(bookTitle)}
                  >
                    <span className="book-btn-left">
                      <BookOpen size={15} />
                      <span>{bookTitle}</span>
                    </span>
                    <span className={`book-chevron ${isOpen ? 'open' : ''}`}>
                      <ChevronDown size={16} />
                    </span>
                  </button>

                  {isOpen && (
                    <div className="chapter-list">
                      {chapters.map((deck) => (
                        <button
                          key={deck.id}
                          className={
                            selectedDeck?.id === deck.id
                              ? 'chapter-btn active'
                              : 'chapter-btn'
                          }
                          onClick={() => setSelectedDeckId(deck.id)}
                        >
                          <span className="chapter-name">
                            {deck.chapterTitle || deck.title}
                          </span>
                          <small>{deck.cards.length} cards</small>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="sidebar-block">
          <div className="sidebar-label">Filters</div>
          <div className="toggle-row">
            <button
              className={onlyFavorites ? 'filter-chip active' : 'filter-chip'}
              onClick={() => setOnlyFavorites((v) => !v)}
            >
              <Heart size={14} />
              Favorites
            </button>
            <button
              className={onlyFlagged ? 'filter-chip active' : 'filter-chip'}
              onClick={() => setOnlyFlagged((v) => !v)}
            >
              <Flag size={14} />
              Flagged
            </button>
          </div>
        </div>

        <div className="sidebar-block">
          <div className="sidebar-label">Data</div>
          <div className="toggle-row">
            <button className="action-btn" onClick={exportDecks}>
              <Download size={14} />
              Export
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div>
            <div className="deck-title">
              {selectedDeck?.chapterTitle ?? 'No chapter selected'}
            </div>
            <div className="deck-subtitle">
              {selectedDeck?.bookTitle?.trim() || 'Unsorted Book'}
            </div>
            <div className="deck-meta">
              {filteredCards.length} shown • {progress.total} total •{' '}
              {progress.due} due • {progress.learned} learned
            </div>
          </div>

          <div className="search-wrap">
            <Search size={16} className="search-icon" />
            <input
              className="text-input search-input"
              placeholder="Search this chapter"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="stats-grid">
          <div className="stat-card">
            <span>Total</span>
            <strong>{progress.total}</strong>
          </div>
          <div className="stat-card">
            <span>Favorites</span>
            <strong>{progress.favorites}</strong>
          </div>
          <div className="stat-card">
            <span>Flagged</span>
            <strong>{progress.flagged}</strong>
          </div>
          <div className="stat-card">
            <span>Due now</span>
            <strong>{progress.due}</strong>
          </div>
        </div>

        <div className="toolbar">
          <div className="toolbar-left">
            <button className="action-btn" onClick={shuffleCards}>
              <Shuffle size={14} />
              Shuffle
            </button>
            <button
              className="action-btn"
              onClick={toggleFavorite}
              disabled={!currentCard}
            >
              <Star size={14} />
              {currentCard?.favorite ? 'Unfavorite' : 'Favorite'}
            </button>
            <button
              className="action-btn"
              onClick={toggleFlag}
              disabled={!currentCard}
            >
              <Flag size={14} />
              {currentCard?.flagged ? 'Unflag' : 'Flag'}
            </button>
          </div>

          <div className="toolbar-right">
            Card {filteredCards.length ? cardIndex + 1 : 0} /{' '}
            {filteredCards.length}
          </div>
        </div>

        <div className="card-stage">
          <AnimatePresence mode="wait">
            {currentCard ? (
              <motion.button
                key={`${currentCard.id}-${showBack}-${studyMode}`}
                className={`flashcard ${
                  currentCard.favorite ? 'favorite' : ''
                } ${currentCard.flagged ? 'flagged' : ''}`}
                onClick={() => studyMode !== 'quiz' && setShowBack((v) => !v)}
                initial={{ opacity: 0, y: 16, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -16, scale: 0.98 }}
                transition={{ duration: 0.18 }}
              >
                <div className="flashcard-top">
                  <span>
                    {studyMode === 'quiz'
                      ? 'Question'
                      : showBack
                      ? 'Back'
                      : 'Front'}
                  </span>
                  <div className="badge-row">
                    {currentCard.favorite && (
                      <span className="mini-badge">
                        <Heart size={12} />
                        Favorite
                      </span>
                    )}
                    {currentCard.flagged && (
                      <span className="mini-badge flag">
                        <Flag size={12} />
                        Flagged
                      </span>
                    )}
                  </div>
                </div>

                <div className="flashcard-body">
                  {studyMode === 'quiz'
                    ? currentCard.front
                    : showBack
                    ? currentCard.back
                    : currentCard.front}
                </div>

                <div className="flashcard-bottom">
                  {studyMode === 'quiz'
                    ? 'Type your answer below and check yourself.'
                    : 'Click the card to flip.'}
                </div>
              </motion.button>
            ) : (
              <div className="flashcard empty-card">
                <div className="flashcard-body empty-text">
                  No cards match this view.
                </div>
              </div>
            )}
          </AnimatePresence>
        </div>

        {studyMode === 'quiz' && currentCard && (
          <div className="panel-block">
            <textarea
              className="text-area"
              placeholder="Type your answer here"
              value={quizAnswer}
              onChange={(e) => setQuizAnswer(e.target.value)}
              rows={4}
            />
            <div className="toggle-row">
              <button className="action-btn primary" onClick={checkQuiz}>
                Check answer
              </button>
              <button className="action-btn" onClick={() => setShowBack(true)}>
                Reveal
              </button>
            </div>
            {quizFeedback && <div className="feedback">{quizFeedback}</div>}
            {showBack && <div className="answer-box">{currentCard.back}</div>}
          </div>
        )}

        {studyMode === 'spaced' && currentCard && (
          <div className="panel-block">
            <div className="feedback">Flip the card, then grade it.</div>
            <div className="toggle-row">
              <button
                className="action-btn danger"
                onClick={() => gradeSpaced('again')}
              >
                Again
              </button>
              <button
                className="action-btn"
                onClick={() => gradeSpaced('good')}
              >
                Good
              </button>
              <button
                className="action-btn primary"
                onClick={() => gradeSpaced('easy')}
              >
                Easy
              </button>
            </div>
          </div>
        )}

        <div className="nav-row">
          <button className="nav-btn" onClick={prevCard}>
            <ChevronLeft size={18} />
            Previous
          </button>
          <button
            className="nav-btn primary"
            onClick={() => setShowBack((v) => !v)}
            disabled={!currentCard}
          >
            Flip
          </button>
          <button className="nav-btn" onClick={nextCard}>
            Next
            <ChevronRight size={18} />
          </button>
        </div>
      </main>
    </div>
  );
}
