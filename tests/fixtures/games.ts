export const FOOLS_MATE = `[Event "Fixture"]
[White "Ann"]
[Black "Ben"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1`;

/** Original game that ends in resignation and covers castling, clocks, comments, NAGs and variations. */
export const ANNOTATED = `[Event "Club night"]
[Site "?"]
[Date "2025.03.14"]
[Round "2"]
[White "Mira Holt"]
[Black "Jonas Pell"]
[Result "1-0"]
[WhiteElo "1640"]
[BlackElo "1588"]
[TimeControl "600+5"]
[Termination "Jonas Pell resigned"]

{Opening remark} 1. e4 {[%clk 0:10:02] my usual} e5 {[%clk 0:10:01]} 2. Nf3 Nc6 3. Bc4 Bc5
4. c3 Nf6 (4... Qe7 5. O-O (5. d4 exd4) 5... d6) 5. d4 exd4 6. cxd4 Bb4+ 7. Nc3 $1 Nxe4 8. O-O Bxc3
9. d5! Bf6 10. Re1 Ne7 11. Rxe4 d6 12. Bg5 Bxg5 13. Nxg5 O-O 14. Nxh7 ; a known sacrifice
14... Kxh7 15. Qh5+ Kg8 16. Rh4 f6?? 17. Bd3 {strong} 1-0`;

export const CUSTOM_BLACK = `[White "Study"]
[Black "Study"]
[Result "*"]
[SetUp "1"]
[FEN "8/2k5/8/8/8/2K5/6p1/8 b - - 4 57"]

57... g1=N 58. Kd4 Nf3+ *`;

export const EN_PASSANT = `[Result "*"]

1. e4 a6 2. e5 d5 3. exd6 Qxd6 *`;

export const STALEMATE = `[Result "1/2-1/2"]
[SetUp "1"]
[FEN "7k/8/6K1/8/8/8/5Q2/8 w - - 0 1"]

1. Qf7 1/2-1/2`;

export const REPETITION = `[Result "1/2-1/2"]

1. Nf3 Nf6 2. Ng1 Ng8 3. Nf3 Nf6 4. Ng1 Ng8 1/2-1/2`;
