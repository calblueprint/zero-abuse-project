"use client";

import type { LibraryRow } from "@/lib/research-library/rows";
import { useMemo, useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import SearchIcon from "@/assets/icons/research-library/create/search.svg";
import TickIcon from "@/assets/icons/research-library/create/tick.svg";
import SelectMenu from "@/components/SelectMenu";
import { matchesSearch } from "@/lib/research-library/rows";
import COLORS from "@/styles/colors";
import CreateDialog, {
  CancelButton,
  FieldLabel,
  FooterActions,
  SubmitButton,
  TextArea,
  TextInput,
} from "./CreateDialog";

type Sort = "Newest" | "Oldest";
const SORT_OPTIONS = [
  { value: "Newest", label: "Newest" },
  { value: "Oldest", label: "Oldest" },
] as const;

/**
 * "Create pattern" (Figma 3.4): pick existing incidents that point to the
 * same trend, then give the pattern a title and description.
 */
export default function CreatePatternDialog({
  open,
  incidents,
  onClose,
  onCreate,
}: {
  open: boolean;
  /** Incidents that can go in a pattern (not archived). */
  incidents: LibraryRow[];
  onClose: () => void;
  onCreate: (input: {
    title: string;
    description: string;
    incidents: LibraryRow[];
  }) => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const canCreate = selected.size > 0 && title.trim().length > 0;

  const reset = () => {
    setSelected(new Set());
    setTitle("");
    setDescription("");
  };
  const close = () => {
    reset();
    onClose();
  };

  return (
    <CreateDialog
      open={open}
      onClose={close}
      onSubmit={() => {
        if (!canCreate) return;
        onCreate({
          title: title.trim(),
          description: description.trim(),
          incidents: incidents.filter(row => selected.has(row.id)),
        });
        close();
      }}
      title="Create pattern"
      description="Choose the incidents that point to the same trend, then describe it."
      footer={
        <>
          <Selection>
            {selected.size > 0 ? (
              <>
                <strong>
                  {selected.size}{" "}
                  {selected.size === 1 ? "incident" : "incidents"} selected
                </strong>
                <ClearButton
                  type="button"
                  onClick={() => setSelected(new Set())}
                >
                  Clear
                </ClearButton>
              </>
            ) : (
              <Muted>Pick at least one incident</Muted>
            )}
          </Selection>
          <FooterActions>
            <CancelButton type="button" onClick={close}>
              Cancel
            </CancelButton>
            <SubmitButton type="submit" disabled={!canCreate}>
              Create pattern
            </SubmitButton>
          </FooterActions>
        </>
      }
    >
      <IncidentPicker
        incidents={incidents}
        selected={selected}
        onSelectedChange={setSelected}
      />
      <FieldLabel>
        Pattern title
        <TextInput
          value={title}
          maxLength={200}
          required
          onChange={event => setTitle(event.target.value)}
        />
      </FieldLabel>
      <FieldLabel>
        Description
        <TextArea
          value={description}
          maxLength={2000}
          onChange={event => setDescription(event.target.value)}
        />
      </FieldLabel>
    </CreateDialog>
  );
}

function IncidentPicker({
  incidents,
  selected,
  onSelectedChange,
}: {
  incidents: LibraryRow[];
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: ReadonlySet<string>) => void;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("Newest");

  const visible = useMemo(() => {
    const direction = sort === "Oldest" ? 1 : -1;
    return incidents
      .filter(row => matchesSearch(row, query))
      .sort((a, b) => {
        if (!a.sortDate || !b.sortDate)
          return a.sortDate ? -1 : b.sortDate ? 1 : 0;
        return a.sortDate.localeCompare(b.sortDate) * direction;
      });
  }, [incidents, query, sort]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectedChange(next);
  };

  return (
    <Picker role="group" aria-labelledby="create-pattern-incidents">
      <PickerLabel id="create-pattern-incidents">Incidents</PickerLabel>
      <Toolbar>
        <SearchField>
          <Image src={SearchIcon} alt="" width={16} height={16} />
          <SearchInput
            type="search"
            value={query}
            placeholder="Search incidents"
            aria-label="Search incidents"
            data-autofocus
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              // Enter searches; it shouldn't submit the form.
              if (event.key === "Enter") event.preventDefault();
            }}
          />
        </SearchField>
        <SortSlot>
          <SelectMenu
            variant="pill"
            pillLabel="Sort"
            options={SORT_OPTIONS}
            value={sort}
            onChange={value => setSort(value as Sort)}
          />
        </SortSlot>
      </Toolbar>
      <List>
        {visible.length === 0 ? (
          <Empty>
            {query.trim()
              ? `No incidents match “${query.trim()}”.`
              : "There are no incidents to add yet."}
          </Empty>
        ) : (
          visible.map(row => {
            const checked = selected.has(row.id);
            const kind = row.meta.split(" · ")[0] || "Incident";
            return (
              <Row key={row.id} $checked={checked}>
                <RowText>
                  <RowTitle>{row.title}</RowTitle>
                  <RowMeta>
                    {kind} · {row.date}
                  </RowMeta>
                </RowText>
                <Checkbox
                  type="checkbox"
                  checked={checked}
                  aria-label={`Add ${row.title}`}
                  onChange={() => toggle(row.id)}
                />
              </Row>
            );
          })
        )}
      </List>
    </Picker>
  );
}

const Picker = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

const PickerLabel = styled.span`
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

const Toolbar = styled.div`
  display: flex;
  gap: 8px;
`;

const SearchField = styled.label`
  display: flex;
  flex: 1;
  align-items: center;
  gap: 10px;
  min-width: 0;
  height: 40px;
  padding: 0 14px;
  border: 1px solid ${COLORS.rdBorderStrong};
  border-radius: 999px;
  background: ${COLORS.surface};

  &:focus-within {
    border-color: ${COLORS.rdFocusBorder};
    box-shadow: 0 0 0 3px rgba(29, 91, 216, 0.14);
  }
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  outline: none;
  background: none;
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  line-height: 20px;

  &::placeholder {
    color: ${COLORS.rdTextMuted};
  }
`;

// Restyles the shared SelectMenu pill to the dialog's sort control.
const SortSlot = styled.div`
  display: flex;
  flex: none;

  > button {
    height: 40px;
    padding: 0 14px;
    border-color: ${COLORS.rdBorderStrong};
    background: ${COLORS.surface};
    font-family: inherit;

    > span:first-child {
      color: ${COLORS.rdTextMuted};
    }

    > span:nth-child(2) {
      color: ${COLORS.rdTextInk};
    }
  }
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 272px;
  overflow-y: auto;
`;

const Row = styled.label<{ $checked: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: 16px;
  background: ${({ $checked }) => ($checked ? COLORS.rdTintNeutral : "transparent")};
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }
`;

const RowText = styled.span`
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const RowTitle = styled.span`
  color: ${COLORS.rdTextInk};
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
`;

const RowMeta = styled.span`
  color: ${COLORS.rdTextMuted};
  font-size: 13px;
  line-height: 18px;
`;

const Checkbox = styled.input`
  flex: none;
  width: 20px;
  height: 20px;
  margin: 0;
  border: 1.5px solid ${COLORS.rdCheckboxBorder};
  border-radius: 4px;
  appearance: none;
  cursor: pointer;

  &:checked {
    border: none;
    background: url(${TickIcon.src}) center / 12px 12px no-repeat
      ${COLORS.rdAccent};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Empty = styled.p`
  margin: 0;
  padding: 16px 14px;
  color: ${COLORS.rdTextSubtle};
  font-size: 13.5px;
`;

const Selection = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 14px;
  line-height: 20px;

  strong {
    color: ${COLORS.rdTextInk};
    font-weight: 500;
  }
`;

const ClearButton = styled.button`
  padding: 0;
  border: none;
  background: none;
  color: ${COLORS.rdTextSecondary};
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
`;

const Muted = styled.span`
  color: ${COLORS.rdTextMuted};
`;
