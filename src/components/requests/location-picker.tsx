"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useFormContext } from "react-hook-form";
import "leaflet/dist/leaflet.css";

import type { DivIcon, LeafletMouseEvent, Map as LeafletMap, Marker } from "leaflet";

import type { BloodRequestFormInput } from "@/lib/validators/blood-request";

export type HospitalSearchResult = {
  id: string;
  name: string;
  district?: string;
  lat: number;
  lng: number;
};

export function formatHospitalDisplay(result: Pick<HospitalSearchResult, "name" | "district">) {
  const trimmedName = result.name.trim();
  const name = trimmedName.length ? trimmedName : "Unnamed hospital";
  const trimmedDistrict = result.district?.trim() ?? "";
  const district = trimmedDistrict.length ? trimmedDistrict : "Unknown District";
  return `${name} - ${district}, Bangladesh`;
}

type LocationPickerProps = {
  onError?: (message: string) => void;
  searchResults?: HospitalSearchResult[];
  pendingSelection?: HospitalSearchResult | null;
  onPendingSelectionHandled?: () => void;
  onLocationPicked?: () => void;
};

type ResolveLocationResponse = {
  divisionId: number | null;
  districtId: number | null;
  upazilaId: number | null;
};

const DEFAULT_CENTER: [number, number] = [23.8103, 90.4125];
const DEFAULT_ZOOM = 12;

export function LocationPicker({
  onError,
  searchResults = [],
  pendingSelection,
  onPendingSelectionHandled,
  onLocationPicked,
}: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const iconRef = useRef<DivIcon | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const searchMarkersRef = useRef<Marker[]>([]);
  const searchMarkerIconRef = useRef<DivIcon | null>(null);
  const lastCoordsRef = useRef<[number, number] | null>(null);
  const { setValue, watch } = useFormContext<BloodRequestFormInput>();
  const addressLabel = watch("addressLabel");

  const [isMapReady, setIsMapReady] = useState(false);
  const [isResolving, setIsResolving] = useState(false);

  const ensureMarker = useCallback(
    (coords: [number, number]) => {
      const L = leafletRef.current;
      const map = mapInstanceRef.current;
      if (!L || !map) {
        return;
      }

      if (!markerRef.current) {
        markerRef.current = L.marker(coords, { icon: iconRef.current ?? undefined }).addTo(map);
      } else {
        try {
          markerRef.current.setLatLng(coords);
        } catch (error) {
          markerRef.current.remove();
          markerRef.current = L.marker(coords, { icon: iconRef.current ?? undefined }).addTo(map);
        }
        if (!markerRef.current.getElement()) {
          markerRef.current.remove();
          markerRef.current = L.marker(coords, { icon: iconRef.current ?? undefined }).addTo(map);
        }
      }

      try {
        map.flyTo(coords, Math.max(map.getZoom(), 14), { duration: 0.35 });
      } catch (error) {
        // Map may be mid-teardown; ignore.
      }
    },
    [],
  );

  const assignResolvedLocation = useCallback(
    (resolved: ResolveLocationResponse) => {
      const divisionValue = resolved.divisionId ? String(resolved.divisionId) : "";
      const districtValue = resolved.districtId ? String(resolved.districtId) : "";
      const upazilaValue = resolved.upazilaId ? String(resolved.upazilaId) : "";

      setValue("divisionId", divisionValue, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("districtId", districtValue, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("upazilaId", upazilaValue, {
        shouldDirty: true,
        shouldValidate: true,
      });
    },
    [setValue],
  );

  const resolveAdministrativeArea = useCallback(
    async (latitude: number, longitude: number, address?: { state?: string; district?: string; upazila?: string }) => {
      try {
        const response = await fetch("/api/geo/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ latitude, longitude, address }),
        });

        if (!response.ok) {
          throw new Error("Unable to match the selected location to a division/district");
        }

        const payload = (await response.json()) as ResolveLocationResponse;
        assignResolvedLocation(payload);
      } catch (error) {
        if (onError) {
          const message = error instanceof Error ? error.message : "Failed to resolve administrative area";
          onError(message);
        }
      }
    },
    [assignResolvedLocation, onError],
  );

  const handleSelection = useCallback(
    async (lat: number, lng: number) => {
      const L = leafletRef.current;
      if (!L) {
        return;
      }

      const coordinateLabel = `Lat ${lat.toFixed(5)}, Lng ${lng.toFixed(5)}`;

      setValue("latitude", String(lat), {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("longitude", String(lng), {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("addressLabel", coordinateLabel, {
        shouldDirty: true,
        shouldValidate: false,
      });
      setValue("location", coordinateLabel, {
        shouldDirty: true,
        shouldValidate: true,
      });

      lastCoordsRef.current = [lat, lng];
      ensureMarker([lat, lng]);
      onLocationPicked?.();
      assignResolvedLocation({ divisionId: null, districtId: null, upazilaId: null });

      setIsResolving(true);
      try {
        const reverseUrl = new URL("https://nominatim.openstreetmap.org/reverse");
        reverseUrl.searchParams.set("format", "jsonv2");
        reverseUrl.searchParams.set("lat", String(lat));
        reverseUrl.searchParams.set("lon", String(lng));
        reverseUrl.searchParams.set("zoom", "16");
        reverseUrl.searchParams.set("addressdetails", "1");

        const response = await fetch(reverseUrl.toString(), {
          headers: {
            Accept: "application/json",
          },
        });

        if (!response.ok) {
          throw new Error("Failed to look up address for the selected point");
        }

        const data: {
          display_name?: string;
          address?: {
            state?: string;
            county?: string;
            district?: string;
            city?: string;
            town?: string;
            village?: string;
            municipality?: string;
            suburb?: string;
            neighbourhood?: string;
            road?: string;
            hamlet?: string;
            quarter?: string;
            hospital?: string;
            clinic?: string;
            medical?: string;
            doctors?: string;
            amenity?: string;
          };
        } = await response.json();

        const label = data.display_name ?? "";
        const normalizedLabel = label.trim();

        const deriveLocationText = () => {
          const address = data.address;
          if (!address) {
            return normalizedLabel;
          }

          const hospital = address.hospital ?? address.clinic ?? address.medical ?? address.doctors ?? address.amenity;
          const street = address.road ?? address.neighbourhood ?? address.suburb ?? address.quarter;
          const city = address.city ?? address.town ?? address.municipality ?? address.village ?? address.hamlet;
          const district = address.district ?? address.county;
          const state = address.state;

          const parts = [hospital, street, city, district, state]
            .map((part) => (typeof part === "string" ? part.trim() : ""))
            .filter((part) => part.length > 0);

          if (parts.length === 0) {
            return normalizedLabel;
          }

          const deduped: string[] = [];
          for (const part of parts) {
            if (!deduped.some((existing) => existing.localeCompare(part, undefined, { sensitivity: "base" }) === 0)) {
              deduped.push(part);
            }
          }

          return deduped.join(", ");
        };

        const locationText = deriveLocationText();
        const finalLocation = locationText.length > 0 ? locationText : coordinateLabel;

        setValue("addressLabel", finalLocation, {
          shouldDirty: true,
          shouldValidate: false,
        });
        setValue("location", finalLocation, {
          shouldDirty: true,
          shouldValidate: true,
        });

        await resolveAdministrativeArea(lat, lng, {
          state: data.address?.state,
          district: data.address?.district ?? data.address?.county,
          upazila:
            data.address?.city ??
            data.address?.town ??
            data.address?.municipality ??
            data.address?.village ??
            data.address?.suburb,
        });
      } catch (error) {
        if (onError) {
          const message = error instanceof Error ? error.message : "Unable to process the selected location";
          onError(message);
        }
        setValue("location", coordinateLabel, {
          shouldDirty: true,
          shouldValidate: true,
        });
      } finally {
        setIsResolving(false);
      }
    },
    [assignResolvedLocation, ensureMarker, onError, onLocationPicked, resolveAdministrativeArea, setValue],
  );

  useEffect(() => {
    let isMounted = true;

    async function initialiseMap() {
      const L = await import("leaflet");
      if (!isMounted || !containerRef.current) {
        return;
      }

      leafletRef.current = L;
      const buildPinSvg = (outer: string, inner: string) => `
        <svg width="38" height="54" viewBox="0 0 38 54" xmlns="http://www.w3.org/2000/svg" style="display:block">
          <path d="M19 0C8.506 0 0 8.506 0 19c0 14.25 19 35 19 35s19-20.75 19-35C38 8.506 29.494 0 19 0z" fill="${outer}" stroke="rgba(0,0,0,0.08)" stroke-width="1"/>
          <circle cx="19" cy="18" r="6" fill="${inner}" />
        </svg>`;

      iconRef.current = L.divIcon({
        className: "lifedrop-selected-pin",
        html: buildPinSvg("#fb7185", "#fff"),
        iconSize: [38, 54],
        iconAnchor: [19, 52],
      });

      searchMarkerIconRef.current = L.divIcon({
        className: "lifedrop-search-pin",
        html: buildPinSvg("#fcd5ce", "#fb7185"),
        iconSize: [34, 48],
        iconAnchor: [17, 46],
      });

      const map = L.map(containerRef.current, {
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        zoomControl: true,
      });

      mapInstanceRef.current = map;

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "© OpenStreetMap contributors",
        maxZoom: 18,
      }).addTo(map);

      map.on("click", (event: LeafletMouseEvent) => {
        handleSelection(event.latlng.lat, event.latlng.lng);
      });

      setIsMapReady(true);
      if (lastCoordsRef.current) {
        ensureMarker(lastCoordsRef.current);
      }
    }

    initialiseMap().catch((error) => {
      if (onError) {
        const message = error instanceof Error ? error.message : "Failed to initialise map";
        onError(message);
      }
    });

    return () => {
      isMounted = false;
      const map = mapInstanceRef.current;
      map?.off();
      map?.remove();
      mapInstanceRef.current = null;
      markerRef.current = null;

      if (map) {
        searchMarkersRef.current.forEach((marker) => {
          marker.off("click");
          map.removeLayer(marker);
        });
      }
      searchMarkersRef.current = [];
    };
  }, [ensureMarker, handleSelection, onError]);

  const useCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      onError?.("Geolocation is not supported by this browser");
      return;
    }

    setIsResolving(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        handleSelection(position.coords.latitude, position.coords.longitude);
      },
      (error) => {
        setIsResolving(false);
        onError?.(error.message || "Unable to fetch current location");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  }, [handleSelection, onError]);

  const handleSearchMarkerClick = useCallback(
    (result: HospitalSearchResult) => {
      if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) {
        return;
      }

      if (mapInstanceRef.current) {
        mapInstanceRef.current.flyTo([result.lat, result.lng], 16, { duration: 0.35 });
      }

      handleSelection(result.lat, result.lng);
    },
    [handleSelection],
  );

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapInstanceRef.current;
    if (!L || !map) {
      return;
    }

    searchMarkersRef.current.forEach((marker) => {
      marker.off("click");
      map.removeLayer(marker);
    });
    searchMarkersRef.current = [];

    if (searchResults.length === 0) {
      return;
    }

    searchResults.forEach((result) => {
      if (!Number.isFinite(result.lat) || !Number.isFinite(result.lng)) {
        return;
      }

      const tooltipText = formatHospitalDisplay(result);
      const marker = L.marker([result.lat, result.lng], {
        icon: searchMarkerIconRef.current ?? undefined,
        zIndexOffset: 30,
      })
        .addTo(map)
        .bindTooltip(tooltipText, { direction: "top" });

      marker.on("click", () => handleSearchMarkerClick(result));
      searchMarkersRef.current.push(marker);
    });
  }, [handleSearchMarkerClick, isMapReady, searchResults]);

  useEffect(() => {
    if (!pendingSelection) {
      return;
    }

    if (!Number.isFinite(pendingSelection.lat) || !Number.isFinite(pendingSelection.lng)) {
      onPendingSelectionHandled?.();
      return;
    }

    if (mapInstanceRef.current) {
      mapInstanceRef.current.flyTo([pendingSelection.lat, pendingSelection.lng], 16, { duration: 0.35 });
    }

    handleSelection(pendingSelection.lat, pendingSelection.lng);
    onPendingSelectionHandled?.();
  }, [handleSelection, onPendingSelectionHandled, pendingSelection]);

  return (
    <div className="space-y-3">
      <div className="relative h-72 w-full overflow-hidden rounded-md border border-rose-500/40 bg-white dark:bg-rose-950/40">
        <div ref={containerRef} className="absolute inset-0" />
        {!isMapReady ? (
          <div className="flex h-full w-full items-center justify-center text-sm" style={{ color: "#1f2937" }}>
            Loading map…
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
        <p className="font-medium" style={{ color: "var(--color-text-primary)" }}>
          {addressLabel
            ? `Selected location: ${addressLabel}`
            : "Tap any hospital marker or anywhere on the map to set the location."}
        </p>
        <button
          type="button"
          onClick={useCurrentLocation}
          className="self-start rounded-md border border-rose-600 bg-white px-3 py-1.5 font-medium transition hover:bg-rose-50 dark:bg-rose-950/40 dark:hover:bg-rose-500/10"
          style={{ color: "var(--color-text-primary)" }}
          disabled={isResolving}
        >
          {isResolving ? "Locating…" : "Use current location"}
        </button>
      </div>
      <div className="rounded-md border border-dashed border-rose-500/40 bg-white/40 p-3 text-[11px] text-secondary dark:bg-rose-950/30">
        Search beneath the hospital input to drop highlighted pins, or tap anywhere on the map for a custom spot.
      </div>
    </div>
  );
}
