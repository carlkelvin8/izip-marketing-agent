import { ImageIcon, MessageCircle, Share2, ThumbsUp } from "lucide-react";
import { channelName } from "@/lib/api";

const SOCIAL = new Set(["facebook", "instagram", "tiktok", "linkedin", "x"]);

/** Hashtags stand out the way they do on the channel. */
function Text({ text }: { text: string }) {
  return text.split(/(#[\p{L}\p{N}_]+)/u).map((part, i) =>
    part.startsWith("#") ? (
      <span key={i} className="text-lagoon">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0]?.toUpperCase())
    .join("");

/**
 * Roughly how a post reads on its channel, to check the wording before it goes out. A likeness, not a copy
 * of the channel's design, and it does not claim the post was or will be published by Izip.
 */
export function PostPreview({
  orgName,
  channel,
  text,
  visualBrief,
  when,
}: {
  orgName: string;
  channel: string;
  text: string;
  visualBrief?: string | null;
  when: string;
}) {
  const social = SOCIAL.has(channel);
  return (
    <figure className="grid gap-3 rounded-sm border border-lattice bg-pane p-4">
      <figcaption className="sr-only">Preview of the {channelName(channel)} post</figcaption>
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-full bg-lagoon text-sm font-extrabold text-on-lagoon"
        >
          {initials(orgName) || "?"}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold">{orgName}</p>
          <p className="text-xs text-soft">
            {channelName(channel)} · {when}
          </p>
        </div>
      </div>
      <p className="break-words whitespace-pre-wrap">
        {text.trim() ? <Text text={text} /> : <span className="text-soft">The text shows here.</span>}
      </p>
      {visualBrief ? (
        <div className="grid min-h-28 place-items-center gap-1 rounded-sm bg-wash p-4 text-center text-sm text-soft">
          <ImageIcon aria-hidden className="size-5" />
          <span className="max-w-sm break-words">Picture or video: {visualBrief}</span>
        </div>
      ) : null}
      {social ? (
        <div aria-hidden className="flex gap-6 border-t border-lattice pt-2.5 text-sm font-semibold text-soft">
          <span className="flex items-center gap-1.5">
            <ThumbsUp className="size-4" /> Like
          </span>
          <span className="flex items-center gap-1.5">
            <MessageCircle className="size-4" /> Comment
          </span>
          <span className="flex items-center gap-1.5">
            <Share2 className="size-4" /> Share
          </span>
        </div>
      ) : null}
    </figure>
  );
}
