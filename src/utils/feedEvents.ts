import { DeviceEventEmitter, EmitterSubscription } from "react-native";

const HOME_FEED_REFRESH_EVENT = "home_feed_refresh";
const BLOCKS_CHANGED_EVENT = "blocks_changed";

export const emitHomeFeedRefresh = () => {
  DeviceEventEmitter.emit(HOME_FEED_REFRESH_EVENT);
};

export const emitBlocksChanged = () => {
  DeviceEventEmitter.emit(BLOCKS_CHANGED_EVENT);
  emitHomeFeedRefresh();
};

export const onHomeFeedRefresh = (
  callback: () => void,
): EmitterSubscription => {
  return DeviceEventEmitter.addListener(HOME_FEED_REFRESH_EVENT, callback);
};

export const onBlocksChanged = (
  callback: () => void,
): EmitterSubscription => {
  return DeviceEventEmitter.addListener(BLOCKS_CHANGED_EVENT, callback);
};

