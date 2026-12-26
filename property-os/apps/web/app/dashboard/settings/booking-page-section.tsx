"use client";

import { useRef, useState } from "react";
import { Copy, ExternalLink, Trash2, Upload } from "lucide-react";
import {
  Button,
  Field,
  Input,
  LinkButton,
  Notice,
  Panel,
  Textarea,
} from "../../components/ui";
import { api } from "../../lib/api";
import { errorText } from "../_catalog/use-load";
import { ConfirmDialog } from "../_catalog/confirm-dialog";
import { SectionPanel, useSection } from "./section";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api";
const UPLOADS_URL = API_BASE.replace("/api", "/uploads");
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const WIDGET_URL =
  process.env.NEXT_PUBLIC_WIDGET_URL ||
  "https://cdn.propertyos.co.za/widget.iife.js";

const photoUrl = (photo: string) =>
  photo.startsWith("http") ? photo : `${UPLOADS_URL}/${photo}`;

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
    window.setTimeout(() => setState("idle"), 2500);
  };
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={<Copy size={16} aria-hidden />}
      onClick={copy}
      aria-label={label}
    >
      {state === "copied"
        ? "Copied"
        : state === "failed"
          ? "Copy failed"
          : "Copy"}
    </Button>
  );
}

export function BookingPageSection({
  propertyId,
  slug,
  canEdit,
  analyticsId,
}: {
  propertyId: string;
  slug?: string;
  canEdit: boolean;
  analyticsId: string;
}) {
  const section = useSection({ analyticsId }, async (v) => {
    await api.patch(`/properties/${propertyId}`, {
      google_analytics_id: v.analyticsId.trim(),
    });
  });
  const url = slug ? `${APP_URL}/book/${slug}` : "";
  const embed = slug
    ? `<script src="${WIDGET_URL}"></script>\n<booking-widget property-slug="${slug}" api-url="${API_BASE}"></booking-widget>`
    : "";

  return (
    <SectionPanel
      id="booking-page"
      title="Booking page"
      description="Where guests book and pay you directly."
      state={section}
      canEdit={canEdit}
    >
      {url ? (
        <>
          <Field
            label="Link to share"
            hint="Put this on WhatsApp, Facebook and your Google listing."
          >
            <div className="flex flex-wrap gap-2">
              <Input readOnly value={url} className="min-w-0 flex-1 basis-60" />
              <CopyButton text={url} label="Copy booking page link" />
              <LinkButton
                variant="secondary"
                size="sm"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                icon={<ExternalLink size={16} aria-hidden />}
              >
                Open
              </LinkButton>
            </div>
          </Field>
          <Field
            label="Code for your own website"
            hint="Paste this into your website where the booking form should appear."
          >
            <div className="space-y-2">
              <Textarea readOnly value={embed} className="font-mono" />
              <CopyButton text={embed} label="Copy website code" />
            </div>
          </Field>
        </>
      ) : (
        <Notice tone="attention">
          Your booking page has no address yet. Contact support to set one.
        </Notice>
      )}
      <Field
        label="Google Analytics ID"
        optional
        hint="Counts visits to your booking page. Looks like G-XXXXXXXXXX."
      >
        <Input
          value={section.value.analyticsId}
          onChange={(e) => section.set({ analyticsId: e.target.value })}
          className="sm:max-w-64"
        />
      </Field>
    </SectionPanel>
  );
}


export function PhotosSection({
  propertyId,
  canEdit,
  initial,
}: {
  propertyId: string;
  canEdit: boolean;
  initial: string[];
}) {
  const [photos, setPhotos] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const upload = async (files: FileList) => {
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      Array.from(files).forEach((f) => body.append("files", f));
      const res = await fetch(`${API_BASE}/properties/${propertyId}/photos`, {
        method: "POST",
        credentials: "include",
        headers: { "X-Requested-With": "propertyos" },
        body,
      });
      if (!res.ok)
        throw new Error(
          "The photos did not upload. Use JPG, PNG or WebP files under 5 MB.",
        );
      const json = await res.json();
      setPhotos(json.data?.photos ?? json.photos ?? []);
    } catch (err) {
      setError(errorText(err, "The photos did not upload."));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    try {
      await api.delete(`/properties/${propertyId}/photos/${removing}`);
      setPhotos((p) => p.filter((x) => x !== removing));
      setRemoving(null);
    } catch (err) {
      setError(errorText(err, "That photo was not removed."));
      setRemoving(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="photos" className="scroll-mt-20">
      <Panel
        title="Photos"
        description="Shown at the top of your booking page. JPG, PNG or WebP, up to 5 MB each."
      >
        {error && (
          <Notice tone="critical" className="mb-4">
            {error}
          </Notice>
        )}
        {photos.length === 0 && (
          <p className="mb-4 text-sm text-muted">
            No photos yet. Guests book more readily when they can see the place.
          </p>
        )}
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {photos.map((photo, i) => (
            <li
              key={photo}
              className="relative aspect-square overflow-hidden rounded-md border border-border bg-sunken"
            >
              <img
                src={photoUrl(photo)}
                alt={`Property photo ${i + 1}`}
                className="size-full object-cover"
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setRemoving(photo)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute right-2 top-2 flex size-11 items-center justify-center rounded-md bg-surface text-critical md:size-9"
                >
                  <Trash2 size={16} aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="mt-4">
            <input
              ref={input}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              id="property-photos"
              aria-label="Choose photos to upload"
              onChange={(e) => e.target.files?.length && upload(e.target.files)}
            />
            <Button
              variant="secondary"
              loading={busy}
              icon={<Upload size={16} aria-hidden />}
              onClick={() => input.current?.click()}
            >
              Add photos
            </Button>
          </div>
        )}
      </Panel>
      <ConfirmDialog
        open={!!removing}
        title="Remove this photo?"
        confirmLabel="Remove photo"
        busy={busy}
        onConfirm={remove}
        onClose={() => setRemoving(null)}
      >
        It disappears from your booking page straight away.
      </ConfirmDialog>
    </div>
  );
}
