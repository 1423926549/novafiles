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
  className = "w-5 h-5",
}: {
  kind: EntryKind;
  className?: string;
}) {
  switch (kind) {
    case "folder":
      return (
        <Folder
          className={`${className} shrink-0 text-amber-500 fill-amber-400/25`}
        />
      );
    case "code":
      return <FileCode2 className={`${className} shrink-0 text-indigo-500`} />;
    case "image":
      return <FileImage className={`${className} shrink-0 text-emerald-500`} />;
    case "video":
      return <FileVideo className={`${className} shrink-0 text-pink-500`} />;
    case "audio":
      return <FileMusic className={`${className} shrink-0 text-purple-500`} />;
    case "doc":
      return <FileText className={`${className} shrink-0 text-sky-500`} />;
    case "archive":
      return (
        <FileArchive className={`${className} shrink-0 text-orange-500`} />
      );
    default:
      return <File className={`${className} shrink-0 text-slate-400`} />;
  }
}
