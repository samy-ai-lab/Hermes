"use client";

import { useState } from "react";
import { useOrg } from "@/lib/org-context";
import { ComposerSheet, PostCard, useFeed } from "@/components/announcements";
import { PageBody, PageHeader } from "@/components/page-header";
import { Button, Empty, ErrorText, Loading, Segmented } from "@/components/ui";

type Filter = "tout" | "sondage" | "evenement";

export default function AnnoncesPage() {
  const o = useOrg();
  const { posts, error, reload } = useFeed(100);
  const [composing, setComposing] = useState(false);
  const [filter, setFilter] = useState<Filter>("tout");

  const list = (posts ?? []).filter((p) => filter === "tout" || p.kind === filter);
  const toVote = (posts ?? []).filter((p) => p.kind === "sondage" && !p.my_vote && !(p.closes_at && new Date(p.closes_at) < new Date())).length;
  const toAnswer = (posts ?? []).filter((p) => p.kind === "evenement" && !p.my_response && p.event_ends_at && new Date(p.event_ends_at) > new Date()).length;
  const pending = [toVote ? `${toVote} sondage${toVote > 1 ? "s" : ""} à voter` : "", toAnswer ? `${toAnswer} événement${toAnswer > 1 ? "s" : ""} à répondre` : ""].filter(Boolean).join(", ");

  return (
    <>
      <PageHeader
        title={`Annonces ${o.org.name}`}
        subtitle={pending ? `${pending}.` : `Le canal de ${o.org.name}.`}
        back={{ href: `/org/${o.org.id}/messages`, label: "Messages" }}
        width="lg:max-w-3xl"
        action={
          o.isStaff ? (
            <Button variant="onInk" onClick={() => setComposing(true)}>
              Nouvelle annonce
            </Button>
          ) : undefined
        }
      />
      <PageBody className="lg:max-w-3xl">
        <Segmented
          label="Filtrer les annonces"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "tout", label: "Tout" },
            { value: "sondage", label: "Sondages", count: toVote },
            { value: "evenement", label: "Événements", count: toAnswer },
          ]}
        />
        <ErrorText error={error} />
        {posts === null && !error && <Loading />}
        {posts !== null && list.length === 0 && (
          <Empty
            action={
              o.isStaff ? (
                <Button variant="secondary" onClick={() => setComposing(true)}>
                  Publier la première annonce
                </Button>
              ) : undefined
            }
          >
            {o.isStaff
              ? "Rien ici pour l'instant. Publie une information, un sondage, ou coche « Prévenir dans le canal » en créant un événement."
              : "Rien ici pour l'instant. Les annonces, sondages et événements du bureau apparaîtront ici."}
          </Empty>
        )}
        {list.map((p) => (
          <PostCard key={p.id} post={p} onChange={reload} />
        ))}
      </PageBody>
      {o.isStaff && <ComposerSheet open={composing} onClose={() => setComposing(false)} onPosted={reload} />}
    </>
  );
}
