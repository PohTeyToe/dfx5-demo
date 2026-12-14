import { Fragment } from "react";

/** An intent label in code style that may wrap after an underscore, never inside a word. */
export default function Intent({ name, className }: { name: string; className?: string }) {
  return (
    <code className={`intent-name ${className ?? ""}`}>
      {name.split("_").map((part, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <>
              _<wbr />
            </>
          )}
          {part}
        </Fragment>
      ))}
    </code>
  );
}
