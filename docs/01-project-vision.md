# Project vision — v1.0

## Problem
Jiten exports useful vocabulary from anime, light novels, games and other Japanese media, including contextual sentences. Raw exports are inconvenient to scan and mine. Migaku works well on clear webpage text, and already identifies known/seen words and creates flashcards. Very large pages can cause parsing slowdowns or failure (the user's experiment with roughly 10,000 individual word lines). The user is comfortable with page refreshes; correct parsing is more important than seamless navigation or global coverage statistics.

## Product
Ttsun is a specialized mining reader, not a general language course. It connects Jiten's data with Migaku's mining capabilities through a Ttsu-like library and reading experience.

- Jiten: user-selected datasets, frequency ordering and example sentences.
- Ttsun: local import, processing, persistent collections, reading and navigation.
- Migaku: parsing, dictionary lookup, known/seen status, contextual mining, optional generated example sentences and flashcards.
- Migaku Memory or Anki: review outside Ttsun.

## Principles
1. Performance first: fast startup, import, navigation and responsive controls.
2. Local first: no required account, backend, cloud sync or dataset upload in v1.
3. Reader first: Japanese text is the main content.
4. Migaku friendly: favor native stable HTML and reliable parsing.
5. Minimal by default: follow Ttsu's library and reading behavior unless mining requires a difference.
6. Customizable: comfortable appearance, pagination and session recovery.
7. Expandable: defer features rather than introduce unnecessary complexity.

## Initial audience and success
Japanese learners using Jiten and Migaku, initially the project owner's own workflow. Success means opening a saved collection, parsing a manageable batch, skipping familiar vocabulary using Migaku's indicators, mining unknown words, and resuming later without reimporting. Performance targets and compatibility will be established empirically.

## References
- https://reader.ttsu.app/
- https://github.com/ttu-ttu/ebook-reader
- https://jiten.moe/
- https://migaku.com/

Independent project; do not imply affiliation. Study Ttsu's implementation if useful; review applicable licenses before reuse. Do not bundle source vocabulary datasets or scrape/mirror Jiten. Direct integration is deferred pending review of API and data terms.
