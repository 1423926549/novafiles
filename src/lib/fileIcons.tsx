import {
  File,
  FileArchive,
  FileCode2,
  FileImage,
  FileMusic,
  FileText,
  FileVideo,
  Folder,
} from "lucide-react";
import type { EntryKind } from "../types/explorer";

export function EntryIcon({
  kind,
  className,
  size,
}: {
  kind: EntryKind;
  className?: string;
  size?: number;
}) {
  const dimClass = className ?? (size === undefined ? "w-5 h-5" : "");
  const sizeProp = size !== undefined ? { size } : {};

  switch (kind) {
    case "folder":
      return (
        <Folder
          {...sizeProp}
          className={`${dimClass} shrink-0 text-amber-500 fill-amber-400/25`}
        />
      );
    case "code":
      return (
        <FileCode2
          {...sizeProp}
          className={`${dimClass} shrink-0 text-indigo-500`}
        />
      );
    case "image":
      return (
        <FileImage
          {...sizeProp}
          className={`${dimClass} shrink-0 text-emerald-500`}
        />
      );
    case "video":
      return (
        <FileVideo
          {...sizeProp}
          className={`${dimClass} shrink-0 text-pink-500`}
        />
      );
    case "audio":
      return (
        <FileMusic
          {...sizeProp}
          className={`${dimClass} shrink-0 text-purple-500`}
        />
      );
    case "doc":
      return (
        <FileText
          {...sizeProp}
          className={`${dimClass} shrink-0 text-sky-500`}
        />
      );
    case "archive":
      return (
        <FileArchive
          {...sizeProp}
          className={`${dimClass} shrink-0 text-orange-500`}
        />
      );
    default:
      return (
        <File
          {...sizeProp}
          className={`${dimClass} shrink-0 text-slate-400`}
        />
      );
  }
}
