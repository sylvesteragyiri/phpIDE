import { memo } from "react";
import { fileIconId, folderIconId, iconUrl, useIconTheme } from "../theme/icons";

type Props = {
  /** File or folder name (not a full path). */
  name: string;
  folder?: boolean;
  expanded?: boolean;
  root?: boolean;
  languageId?: string;
  size?: number;
};

/** A Material Icon Theme icon. Rendered as <img> so each SVG is fetched and decoded once, then cached. */
export const FileIcon = memo(function FileIcon({ name, folder, expanded, root, languageId, size = 16 }: Props) {
  useIconTheme();
  const id = folder ? folderIconId(name, expanded, root) : fileIconId(name, languageId);
  return (
    <img
      src={iconUrl(id)}
      width={size}
      height={size}
      alt=""
      draggable={false}
      decoding="async"
      style={{ flex: "none" }}
    />
  );
});
