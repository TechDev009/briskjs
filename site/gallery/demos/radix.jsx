import * as AccessibleIcon from "@radix-ui/react-accessible-icon";
import * as Accordion from "@radix-ui/react-accordion";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as AspectRatio from "@radix-ui/react-aspect-ratio";
import * as Avatar from "@radix-ui/react-avatar";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as Collapsible from "@radix-ui/react-collapsible";
import * as ContextMenu from "@radix-ui/react-context-menu";
import * as Dialog from "@radix-ui/react-dialog";
import * as Direction from "@radix-ui/react-direction";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as HoverCard from "@radix-ui/react-hover-card";
import * as Label from "@radix-ui/react-label";
import * as Menubar from "@radix-ui/react-menubar";
import * as NavigationMenu from "@radix-ui/react-navigation-menu";
import * as Popover from "@radix-ui/react-popover";
import * as Portal from "@radix-ui/react-portal";
import * as Progress from "@radix-ui/react-progress";
import * as RadioGroup from "@radix-ui/react-radio-group";
import * as ScrollArea from "@radix-ui/react-scroll-area";
import * as Separator from "@radix-ui/react-separator";
import * as Slider from "@radix-ui/react-slider";
import { Slot } from "@radix-ui/react-slot";
import * as Switch from "@radix-ui/react-switch";
import * as Tabs from "@radix-ui/react-tabs";
import * as Toast from "@radix-ui/react-toast";
import * as Toggle from "@radix-ui/react-toggle";
import * as ToggleGroup from "@radix-ui/react-toggle-group";
import * as Toolbar from "@radix-ui/react-toolbar";
import * as Tooltip from "@radix-ui/react-tooltip";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { useState } from "react";
import { demo } from "./demo.js";

const radix = (name, View, ...steps) => demo(`@radix-ui/react-${name}`, View, ...steps);

export const demos = [
  radix("accessible-icon", () => (
    <button type="button">
      <AccessibleIcon.Root label="Close">
        <span>✕</span>
      </AccessibleIcon.Root>
    </button>
  )),
  radix(
    "accordion",
    () => (
      <Accordion.Root type="single" collapsible>
        {["Shipping", "Returns"].map((t) => (
          <Accordion.Item key={t} value={t}>
            <Accordion.Header>
              <Accordion.Trigger id={t}>{t}</Accordion.Trigger>
            </Accordion.Header>
            <Accordion.Content>{t} details</Accordion.Content>
          </Accordion.Item>
        ))}
      </Accordion.Root>
    ),
    ["click", "#Returns"],
  ),
  radix(
    "alert-dialog",
    () => (
      <AlertDialog.Root>
        <AlertDialog.Trigger id="t">Delete</AlertDialog.Trigger>
        <AlertDialog.Portal>
          <AlertDialog.Content className="float">
            <AlertDialog.Title>Delete project?</AlertDialog.Title>
            <AlertDialog.Description>This cannot be undone.</AlertDialog.Description>
            <AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    ),
    ["click", "#t"],
  ),
  radix("aspect-ratio", () => (
    <div style={{ width: 200 }}>
      <AspectRatio.Root ratio={16 / 9}>
        <div className="swatch">16 by 9</div>
      </AspectRatio.Root>
    </div>
  )),
  radix("avatar", () => (
    <Avatar.Root className="avatar">
      <Avatar.Image src="data:," alt="Ada" />
      <Avatar.Fallback>AL</Avatar.Fallback>
    </Avatar.Root>
  )),
  radix(
    "checkbox",
    () => (
      <label>
        <Checkbox.Root id="c" className="box">
          <Checkbox.Indicator>✓</Checkbox.Indicator>
        </Checkbox.Root>{" "}
        Subscribe
      </label>
    ),
    ["click", "#c"],
  ),
  radix(
    "collapsible",
    () => (
      <Collapsible.Root>
        <Collapsible.Trigger id="t">Show more</Collapsible.Trigger>
        <Collapsible.Content>Hidden content</Collapsible.Content>
      </Collapsible.Root>
    ),
    ["click", "#t"],
  ),
  radix(
    "context-menu",
    () => (
      <ContextMenu.Root>
        <ContextMenu.Trigger id="t" className="swatch">
          Right click here
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className="float">
            <ContextMenu.Item>Copy</ContextMenu.Item>
            <ContextMenu.Item>Paste</ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    ),
    ["rightclick", "#t"],
  ),
  radix(
    "dialog",
    () => (
      <Dialog.Root>
        <Dialog.Trigger id="t">Open settings</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Content className="float">
            <Dialog.Title>Settings</Dialog.Title>
            <Dialog.Description>Configure the workspace.</Dialog.Description>
            <Dialog.Close>Close</Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    ),
    ["click", "#t"],
  ),
  radix("direction", () => {
    function Probe() {
      return <p>Reading direction: {Direction.useDirection()}</p>;
    }
    return (
      <Direction.Provider dir="rtl">
        <Probe />
      </Direction.Provider>
    );
  }),
  radix(
    "dropdown-menu",
    () => (
      <DropdownMenu.Root>
        <DropdownMenu.Trigger id="t">Actions</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="float-inline">
            <DropdownMenu.Item>Rename</DropdownMenu.Item>
            <DropdownMenu.Item>Archive</DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    ),
    ["click", "#t"],
  ),
  radix(
    "hover-card",
    () => (
      <HoverCard.Root openDelay={0}>
        <HoverCard.Trigger id="t" href="#profile">
          @ada
        </HoverCard.Trigger>
        <HoverCard.Portal>
          <HoverCard.Content className="float-inline">Ada Lovelace</HoverCard.Content>
        </HoverCard.Portal>
      </HoverCard.Root>
    ),
    ["hover", "#t"],
  ),
  radix("label", () => (
    <>
      <Label.Root htmlFor="name">Name </Label.Root>
      <input id="name" defaultValue="Ada" />
    </>
  )),
  radix(
    "menubar",
    () => (
      <Menubar.Root>
        <Menubar.Menu>
          <Menubar.Trigger id="t">File</Menubar.Trigger>
          <Menubar.Portal>
            <Menubar.Content className="float-inline">
              <Menubar.Item>New tab</Menubar.Item>
            </Menubar.Content>
          </Menubar.Portal>
        </Menubar.Menu>
      </Menubar.Root>
    ),
    ["click", "#t"],
  ),
  radix(
    "navigation-menu",
    () => (
      <NavigationMenu.Root delayDuration={0}>
        <NavigationMenu.List>
          <NavigationMenu.Item>
            <NavigationMenu.Trigger id="t">Products</NavigationMenu.Trigger>
            <NavigationMenu.Content>
              <NavigationMenu.Link href="#a">Analytics</NavigationMenu.Link>
            </NavigationMenu.Content>
          </NavigationMenu.Item>
        </NavigationMenu.List>
        <NavigationMenu.Viewport />
      </NavigationMenu.Root>
    ),
    ["click", "#t"],
  ),
  radix(
    "popover",
    () => (
      <Popover.Root>
        <Popover.Trigger id="t">Share</Popover.Trigger>
        <Popover.Portal>
          <Popover.Content className="float-inline">Copy the link</Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    ),
    ["click", "#t"],
  ),
  radix("portal", () => (
    <Portal.Root>
      <p>Rendered into document.body</p>
    </Portal.Root>
  )),
  radix("progress", () => (
    <Progress.Root value={60} className="progress">
      <Progress.Indicator style={{ width: "60%" }} />
    </Progress.Root>
  )),
  radix(
    "radio-group",
    () => (
      <RadioGroup.Root defaultValue="s" aria-label="Size">
        {["s", "m", "l"].map((v) => (
          <RadioGroup.Item key={v} id={v} value={v} className="box">
            <RadioGroup.Indicator>●</RadioGroup.Indicator>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    ),
    ["click", "#m"],
  ),
  radix("scroll-area", () => (
    <ScrollArea.Root style={{ height: 90, width: 200 }} type="always">
      <ScrollArea.Viewport style={{ height: "100%" }}>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i}>Row {i + 1}</div>
        ))}
      </ScrollArea.Viewport>
      <ScrollArea.Scrollbar orientation="vertical">
        <ScrollArea.Thumb />
      </ScrollArea.Scrollbar>
    </ScrollArea.Root>
  )),
  radix("separator", () => (
    <div>
      Above
      <Separator.Root className="rule" />
      Below
    </div>
  )),
  radix(
    "slider",
    () => (
      <Slider.Root defaultValue={[40]} step={10} className="slider">
        <Slider.Track className="slider-track">
          <Slider.Range className="slider-range" />
        </Slider.Track>
        <Slider.Thumb id="t" className="slider-thumb" aria-label="Volume" />
      </Slider.Root>
    ),
    ["focus", "#t"],
    ["press", "ArrowRight"],
  ),
  radix("slot", () => (
    <Slot className="swatch" data-from="slot">
      <a href="#child">Props merged into the child</a>
    </Slot>
  )),
  radix(
    "switch",
    () => (
      <Switch.Root id="s" className="switch">
        <Switch.Thumb />
      </Switch.Root>
    ),
    ["click", "#s"],
  ),
  radix(
    "tabs",
    () => (
      <Tabs.Root defaultValue="a">
        <Tabs.List>
          <Tabs.Trigger value="a">Overview</Tabs.Trigger>
          <Tabs.Trigger id="b" value="b">
            Activity
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="a">Project overview</Tabs.Content>
        <Tabs.Content value="b">Recent activity</Tabs.Content>
      </Tabs.Root>
    ),
    ["click", "#b"],
  ),
  radix(
    "toast",
    () => {
      const [open, setOpen] = useState(false);
      return (
        <Toast.Provider duration={60000}>
          <button type="button" id="t" onClick={() => setOpen(true)}>
            Save
          </button>
          <Toast.Root open={open} onOpenChange={setOpen}>
            <Toast.Title>Saved</Toast.Title>
          </Toast.Root>
          <Toast.Viewport />
        </Toast.Provider>
      );
    },
    ["click", "#t"],
  ),
  radix(
    "toggle",
    () => (
      <Toggle.Root id="t" aria-label="Bold">
        B
      </Toggle.Root>
    ),
    ["click", "#t"],
  ),
  radix(
    "toggle-group",
    () => (
      <ToggleGroup.Root type="single" defaultValue="left">
        <ToggleGroup.Item value="left">Left</ToggleGroup.Item>
        <ToggleGroup.Item id="r" value="right">
          Right
        </ToggleGroup.Item>
      </ToggleGroup.Root>
    ),
    ["click", "#r"],
  ),
  radix("toolbar", () => (
    <Toolbar.Root aria-label="Formatting">
      <Toolbar.Button>Undo</Toolbar.Button>
      <Toolbar.Separator />
      <Toolbar.Link href="#help">Help</Toolbar.Link>
    </Toolbar.Root>
  )),
  radix(
    "tooltip",
    () => (
      <Tooltip.Provider delayDuration={0}>
        <Tooltip.Root>
          <Tooltip.Trigger id="t">Hover me</Tooltip.Trigger>
          <Tooltip.Portal>
            <Tooltip.Content className="float-inline">Helpful hint</Tooltip.Content>
          </Tooltip.Portal>
        </Tooltip.Root>
      </Tooltip.Provider>
    ),
    ["hover", "#t"],
  ),
  radix("visually-hidden", () => (
    <button type="button">
      ★<VisuallyHidden.Root>Add to favourites</VisuallyHidden.Root>
    </button>
  )),
];
