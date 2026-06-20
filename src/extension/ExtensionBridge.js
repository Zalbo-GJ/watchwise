import { useExtensionBridge } from "./useExtensionBridge";
import { useUpcomingPush } from "./useUpcomingPush";

export default function ExtensionBridge() {
  useExtensionBridge();
  useUpcomingPush();
  return null;
}
