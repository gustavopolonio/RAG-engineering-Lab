import { Identifiers } from "../ui/display";
import { plural } from "../ui/format";
import type { SearchResult } from "./types";

export function RankedMatches({ matches }: { matches: SearchResult["matches"] }) {
  return (
    <ol className="passages">
      {matches.map((match, rank) => (
        <li key={match.chunkId} className="passage">
          <div className="passage-heading">
            <span className="muted">{rank + 1}</span>
            <span className="name">{match.filename}</span>
            <span className="meter" aria-hidden="true">
              <i style={{ width: `${Math.min(1, Math.max(0, match.similarity)) * 100}%` }} />
            </span>
            <strong aria-label={"Similarity " + match.similarity.toFixed(4)}>
              {match.similarity.toFixed(4)}
            </strong>
          </div>
          <pre className="passage-text">{match.content}</pre>
          <p className="passage-meta">
            Chunk {match.position + 1}, {plural(match.tokenCount, "token")}, bytes [
            {match.startByte}, {match.endByte}), tokens [{match.startToken}, {match.endToken})
          </p>
          <Identifiers
            items={[
              ["Document version", match.documentVersionId],
              ["Chunk", match.chunkId],
            ]}
          />
        </li>
      ))}
    </ol>
  );
}
