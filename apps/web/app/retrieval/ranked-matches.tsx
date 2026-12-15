import type { SearchResult } from "./types";

export function RankedMatches({ matches }: { matches: SearchResult["matches"] }) {
  return (
    <ol>
      {matches.map((match, rank) => (
        <li key={match.chunkId} className="retrieval-card retrieval-match">
          <div className="retrieval-match-heading">
            <h5>
              <span className="muted">{rank + 1}.</span> {match.filename}
            </h5>
            <span className="retrieval-score">Similarity {match.similarity.toFixed(4)}</span>
          </div>
          <p className="muted">
            Chunk {match.position + 1} · {match.tokenCount}{" "}
            {match.tokenCount === 1 ? "token" : "tokens"} · bytes [{match.startByte},{" "}
            {match.endByte}) · tokens [{match.startToken}, {match.endToken})
          </p>
          <pre className="source-text">{match.content}</pre>
          <details className="retrieval-identifiers">
            <summary>Source identifiers</summary>
            <p>Document version {match.documentVersionId}</p>
            <p>Chunk {match.chunkId}</p>
          </details>
        </li>
      ))}
    </ol>
  );
}
