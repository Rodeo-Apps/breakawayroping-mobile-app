import { useCallback, useMemo, useState } from "react";
import {
  calculateDistanceBetweenCoordinates,
  getUserCurrentLocation,
  type Coordinates,
} from "@/utils/googleMaps";
import { useArenas } from "./useArenas";
import type { T_ARENA_ROW } from "./arenaTypes";

export type T_ARENA_LIST_ITEM = T_ARENA_ROW & {
  distanceKm?: number;
  distanceLabel?: string;
};

function parseCoord(
  v: number | string | null | undefined,
): number | null {
  if (v == null) return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  const n = parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

export function useArenaFinderList() {
  const {
    arenas,
    loading,
    refresh,
    insertArena,
    updateArena,
    deleteArena,
  } = useArenas();

  const [userCoords, setUserCoords] = useState<Coordinates | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);

  const loadLocation = useCallback(async () => {
    setLocationLoading(true);
    try {
      const res = await getUserCurrentLocation();
      setUserCoords(res.coords);
    } finally {
      setLocationLoading(false);
    }
  }, []);

  const arenasWithDistance: T_ARENA_LIST_ITEM[] = useMemo(() => {
    if (!userCoords) {
      return arenas.map((a) => ({ ...a }));
    }
    const withDist: T_ARENA_LIST_ITEM[] = arenas.map((a) => {
      const lat = parseCoord(a.latitude);
      const lng = parseCoord(a.longitude);
      if (lat == null || lng == null) {
        return { ...a };
      }
      const { distanceKm } = calculateDistanceBetweenCoordinates(userCoords, {
        latitude: lat,
        longitude: lng,
      });
      const rounded =
        distanceKm < 10 ? distanceKm.toFixed(1) : String(Math.round(distanceKm));
      return {
        ...a,
        distanceKm,
        distanceLabel: `${rounded} km`,
      };
    });

    return [...withDist].sort((a: T_ARENA_LIST_ITEM, b: T_ARENA_LIST_ITEM) => {
      const da = a.distanceKm;
      const db = b.distanceKm;
      if (da != null && db != null) return da - db;
      if (da != null) return -1;
      if (db != null) return 1;
      return 0;
    });
  }, [arenas, userCoords]);

  const refreshAll = useCallback(async () => {
    await refresh();
  }, [refresh]);

  return {
    arenas: arenasWithDistance,
    loading,
    locationLoading,
    userCoords,
    loadLocation,
    refresh,
    refreshAll,
    insertArena,
    updateArena,
    deleteArena,
  };
}
