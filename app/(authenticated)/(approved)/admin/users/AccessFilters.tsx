"use client";

import type { AccessStatus, PeopleView } from "./view";
import { useState } from "react";
import Image from "next/image";
import styled from "styled-components";
import SlidersIcon from "@/assets/icons/sliders.svg";
import { PillButton } from "@/components/library/styles";
import useAnchoredPopover from "@/lib/hooks/useAnchoredPopover";
import COLORS from "@/styles/colors";
import { AtlasPrimaryButton, AtlasTextButton } from "@/styles/controls";
import { popoverSurface } from "@/styles/popover";
import AccessTag from "./AccessTag";
import { ACCESS_STATUSES, peopleQuery } from "./view";

type Props = {
  view: PeopleView;
  counts: Record<AccessStatus, number>;
  navigate: (href: string) => void;
};

export default function AccessFilters({ view, counts, navigate }: Props) {
  const popover = useAnchoredPopover({ offset: 8 });
  const [draft, setDraft] = useState<AccessStatus[]>(view.access);
  const applied = view.access.length;

  const apply = (access: AccessStatus[]) => {
    popover.close();
    navigate(`/admin/users${peopleQuery(view, { access })}`);
  };
  const toggle = (status: AccessStatus) =>
    setDraft(current =>
      current.includes(status)
        ? current.filter(item => item !== status)
        : [...current, status],
    );

  return (
    <>
      <Trigger
        {...popover.anchorProps}
        aria-expanded={popover.isOpen}
        aria-haspopup="dialog"
        aria-label={applied ? `Filters, ${applied} applied` : "Filters"}
        onClick={() => setDraft(view.access)}
        type="button"
      >
        <Image src={SlidersIcon} alt="" width={16} height={16} />
        Filters
        {applied > 0 && <Count aria-hidden="true">{applied}</Count>}
      </Trigger>
      <Popover
        {...popover.popoverProps}
        aria-label="Filter people by access"
        role="dialog"
      >
        <Heading>Access</Heading>
        <Options>
          {ACCESS_STATUSES.map(status => {
            const checked = draft.includes(status);
            return (
              <Option key={status}>
                <input
                  checked={checked}
                  onChange={() => toggle(status)}
                  type="checkbox"
                />
                <Check aria-hidden="true" $checked={checked}>
                  {checked && (
                    <svg viewBox="0 0 10 10">
                      <path d="M2 5.2 4.1 7.2 8 3" />
                    </svg>
                  )}
                </Check>
                <AccessTag status={status} />
                <OptionCount>{counts[status]}</OptionCount>
              </Option>
            );
          })}
        </Options>
        <Footer>
          <AtlasTextButton
            onClick={() => {
              setDraft([]);
              apply([]);
            }}
            type="button"
          >
            Clear
          </AtlasTextButton>
          <AtlasPrimaryButton onClick={() => apply(draft)} type="button">
            Apply
          </AtlasPrimaryButton>
        </Footer>
      </Popover>
    </>
  );
}

const Trigger = styled(PillButton)`
  display: flex;
  flex-shrink: 0;
  padding-right: 12px;
  border-color: ${COLORS.rdBorder};
  color: ${COLORS.rdTextInk};
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;

  &:hover {
    background: ${COLORS.rdPanelRail};
  }

  &:focus-visible {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Count = styled.span`
  padding: 1px 6px;
  border-radius: 999px;
  background: ${COLORS.rdAccentTint};
  color: ${COLORS.rdAccent};
  font-size: 12px;
  line-height: 16px;
`;

const Popover = styled.div`
  ${popoverSurface}
  width: min(260px, calc(100vw - 24px));
  padding: 6px;
  border-color: ${COLORS.rdBorder};
  border-radius: 10px;
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.04),
    0 8px 12px rgba(0, 0, 0, 0.08);
  color: ${COLORS.rdTextInk};
`;

const Heading = styled.h2`
  padding: 6px 8px;
  color: ${COLORS.rdTextSubtle};
  font-size: 12.5px;
  font-weight: 500;
  line-height: normal;
`;

const Options = styled.div`
  display: grid;
  gap: 2px;
`;

const Option = styled.label`
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: 8px;
  cursor: pointer;

  &:hover {
    background: ${COLORS.rdTintNeutral};
  }

  input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }

  input:focus-visible + span {
    outline: 2px solid ${COLORS.rdAccent};
    outline-offset: 2px;
  }
`;

const Check = styled.span<{ $checked: boolean }>`
  display: grid;
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  place-items: center;
  border: 1px solid
    ${({ $checked }) => ($checked ? COLORS.rdAccent : COLORS.rdBorderStrong)};
  border-radius: 4px;
  background: ${({ $checked }) =>
    $checked ? COLORS.rdAccent : COLORS.surface};

  svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: #fff;
    stroke-linecap: round;
    stroke-linejoin: round;
    stroke-width: 1.5px;
  }
`;

const OptionCount = styled.span`
  margin-left: auto;
  color: ${COLORS.rdTextFaint};
  font-size: 13px;
`;

const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 6px;
  padding: 8px 4px 2px;
`;
