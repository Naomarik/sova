// The manifest is read anew on each use, through the listings.
import type { Reader } from "../reader.test.helper";

export const READER: Reader[] = [
    {
      module: "extensions",
      names: ["readExtensions", "listedExtensions", "listedExtension", "listedIds", "readExtensionsWithOffers", "installedExtensionCommands", "overseerExtCommands", "installedIdsForKeys", "publishedExtensions", "findExtension"],
    },
  ];
