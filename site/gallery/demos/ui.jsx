import { Disclosure, DisclosureContent, DisclosureProvider } from "@ariakit/react";
import { useClick, useFloating, useInteractions } from "@floating-ui/react";
import { autoUpdate, offset, useFloating as useFloatingDom } from "@floating-ui/react-dom";
import { Menu, MenuButton, MenuItem, MenuItems } from "@headlessui/react";
import { Command } from "cmdk";
import { useCombobox } from "downshift";
import useEmblaCarousel from "embla-carousel-react";
import { OTPInput } from "input-otp";
import { Camera, Search, Star } from "lucide-react";
import { useState } from "react";
import { Button, ToggleButton } from "react-aria-components";
import { createCallable } from "react-call";
import { HexColorPicker } from "react-colorful";
import { DayPicker } from "react-day-picker";
import { useDropzone } from "react-dropzone";
import Cropper from "react-easy-crop";
import MarqueeModule from "react-fast-marquee";
import FocusLock from "react-focus-lock";
import toast, { Toaster as HotToaster } from "react-hot-toast";
import { FaBeer, FaHeart } from "react-icons/fa";
import Skeleton from "react-loading-skeleton";
import Markdown from "react-markdown";
import { NumericFormat } from "react-number-format";
import OtpInput from "react-otp-input";
import QRCode from "react-qr-code";
import { Group, Panel, Separator } from "react-resizable-panels";
import Select from "react-select";
import { BarLoader } from "react-spinners";
import TextareaAutosize from "react-textarea-autosize";
import { Popover } from "react-tiny-popover";
import { Tooltip } from "react-tooltip";
import { Balancer } from "react-wrap-balancer";
import { Toaster, toast as sonner } from "sonner";
import { Drawer } from "vaul";
import { demo } from "./demo.js";

// CommonJS default export: under "type": "module" the import is the whole module object.
const Marquee = MarqueeModule.default ?? MarqueeModule;
const PHOTO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="120"><rect width="200" height="120" fill="#48c"/><circle cx="100" cy="60" r="40" fill="#fc3"/></svg>',
)}`;
const FRUIT = ["Apple", "Banana", "Cherry"];
const OPTIONS = FRUIT.map((label) => ({ value: label, label }));
const Confirm = createCallable(({ call }) => (
  <div className="float">
    <p>Ship the release?</p>
    <button type="button" onClick={() => call.end(true)}>
      Yes
    </button>
  </div>
));

export const demos = [
  demo(
    "@ariakit/react",
    () => (
      <DisclosureProvider>
        <Disclosure id="t">Details</Disclosure>
        <DisclosureContent>Ariakit content</DisclosureContent>
      </DisclosureProvider>
    ),
    ["click", "#t"],
  ),
  demo(
    "@headlessui/react",
    () => (
      <Menu>
        <MenuButton id="t">Options</MenuButton>
        <MenuItems>
          <MenuItem>
            <span>Edit</span>
          </MenuItem>
          <MenuItem>
            <span>Duplicate</span>
          </MenuItem>
        </MenuItems>
      </Menu>
    ),
    ["click", "#t"],
  ),
  demo(
    "react-aria-components",
    () => (
      <>
        <ToggleButton id="t">Pin</ToggleButton> <Button isDisabled>Disabled</Button>
      </>
    ),
    ["click", "#t"],
  ),
  demo(
    "cmdk",
    () => (
      <Command label="Commands">
        <Command.Input placeholder="Search" />
        <Command.List>
          <Command.Empty>No results</Command.Empty>
          {FRUIT.map((f) => (
            <Command.Item key={f}>{f}</Command.Item>
          ))}
        </Command.List>
      </Command>
    ),
    ["type", "[cmdk-input]", "an"],
  ),
  demo(
    "downshift",
    () => {
      const [items, setItems] = useState(FRUIT);
      const box = useCombobox({
        id: "fruit",
        items,
        onInputValueChange: ({ inputValue }) =>
          setItems(FRUIT.filter((f) => f.toLowerCase().includes(inputValue.toLowerCase()))),
      });
      return (
        <>
          <input {...box.getInputProps({ id: "q" })} />
          <ul {...box.getMenuProps()}>
            {box.isOpen &&
              items.map((item, index) => (
                <li key={item} {...box.getItemProps({ item, index })}>
                  {item}
                </li>
              ))}
          </ul>
        </>
      );
    },
    ["type", "#q", "ch"],
  ),
  demo(
    "vaul",
    () => (
      <Drawer.Root>
        <Drawer.Trigger id="t">Open drawer</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content className="float">
            <Drawer.Title>Drawer</Drawer.Title>
            <Drawer.Description>Slides up from below.</Drawer.Description>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    ),
    ["click", "#t"],
  ),
  demo(
    "sonner",
    () => (
      <>
        <button type="button" id="t" onClick={() => sonner("Changes saved", { duration: 60000 })}>
          Notify
        </button>
        <Toaster />
      </>
    ),
    ["click", "#t"],
  ),
  demo(
    "react-hot-toast",
    () => (
      <>
        <button type="button" id="t" onClick={() => toast("Changes saved", { duration: 60000 })}>
          Notify
        </button>
        <HotToaster />
      </>
    ),
    ["click", "#t"],
  ),
  demo("react-select", () => <Select inputId="q" instanceId="s" options={OPTIONS} />, [
    "type",
    "#q",
    "Ban",
  ]),
  demo("react-day-picker", () => (
    <DayPicker mode="single" month={new Date(2026, 0)} today={new Date(2026, 0, 15)} />
  )),
  demo("react-dropzone", () => {
    const { getRootProps, getInputProps } = useDropzone();
    return (
      <div {...getRootProps({ className: "swatch" })}>
        <input {...getInputProps()} />
        Drop files here
      </div>
    );
  }),
  demo("react-colorful", () => <HexColorPicker color="#3b82f6" />),
  demo("react-easy-crop", () => (
    <div style={{ position: "relative", width: 240, height: 160 }}>
      <Cropper image={PHOTO} crop={{ x: 0, y: 0 }} zoom={1} aspect={1} onCropChange={() => {}} />
    </div>
  )),
  demo(
    "input-otp",
    () => (
      <OTPInput
        id="q"
        maxLength={4}
        render={({ slots }) =>
          slots.map((slot, i) => (
            <span key={i} className="box">
              {slot.char}
            </span>
          ))
        }
      />
    ),
    ["type", "#q", "4829"],
  ),
  demo(
    "react-otp-input",
    () => {
      const [code, setCode] = useState("");
      return (
        <OtpInput
          value={code}
          onChange={setCode}
          numInputs={4}
          renderInput={(props, i) => <input {...props} id={`d${i}`} />}
        />
      );
    },
    ["type", "#d0", "7"],
  ),
  demo("react-number-format", () => <NumericFormat id="q" thousandSeparator="," prefix="$" />, [
    "type",
    "#q",
    "1234567",
  ]),
  demo("react-textarea-autosize", () => <TextareaAutosize id="q" />, [
    "type",
    "#q",
    "one\ntwo\nthree",
  ]),
  demo(
    "react-tooltip",
    () => (
      <>
        <button type="button" id="t" data-tooltip-id="tip" data-tooltip-content="Saved just now">
          Status
        </button>
        <Tooltip id="tip" />
      </>
    ),
    ["hover", "#t"],
  ),
  demo(
    "react-tiny-popover",
    () => {
      const [open, setOpen] = useState(false);
      return (
        <Popover isOpen={open} positions={["bottom"]} content={<div className="swatch">Tiny</div>}>
          <button type="button" id="t" onClick={() => setOpen(true)}>
            Open
          </button>
        </Popover>
      );
    },
    ["click", "#t"],
  ),
  demo(
    "@floating-ui/react",
    () => {
      const [open, setOpen] = useState(false);
      const { refs, floatingStyles, context } = useFloating({ open, onOpenChange: setOpen });
      const { getReferenceProps, getFloatingProps } = useInteractions([useClick(context)]);
      return (
        <>
          <button type="button" id="t" ref={refs.setReference} {...getReferenceProps()}>
            Toggle
          </button>
          {open && (
            <div ref={refs.setFloating} style={floatingStyles} {...getFloatingProps()}>
              Floating
            </div>
          )}
        </>
      );
    },
    ["click", "#t"],
  ),
  demo("@floating-ui/react-dom", () => {
    const { refs, floatingStyles } = useFloatingDom({
      middleware: [offset(8)],
      whileElementsMounted: autoUpdate,
    });
    return (
      <>
        <button type="button" ref={refs.setReference}>
          Anchor
        </button>
        <div ref={refs.setFloating} style={floatingStyles} className="swatch">
          Positioned
        </div>
      </>
    );
  }),
  demo(
    "react-call",
    () => (
      <>
        <button type="button" id="t" onClick={() => Confirm.call()}>
          Release
        </button>
        <Confirm.Root />
      </>
    ),
    ["click", "#t"],
  ),
  demo("react-focus-lock", () => (
    <FocusLock>
      <input aria-label="First" placeholder="Focus stays in here" />
      <button type="button">OK</button>
    </FocusLock>
  )),
  demo("react-resizable-panels", () => (
    <Group orientation="horizontal" style={{ height: 80, width: 260 }}>
      <Panel className="swatch">Files</Panel>
      <Separator className="rule-v" />
      <Panel className="swatch">Editor</Panel>
    </Group>
  )),
  demo("embla-carousel-react", () => {
    const [ref] = useEmblaCarousel();
    return (
      <div ref={ref} style={{ overflow: "hidden", width: 220 }}>
        <div style={{ display: "flex" }}>
          {[1, 2, 3].map((n) => (
            <div key={n} className="swatch" style={{ flex: "0 0 100%" }}>
              Slide {n}
            </div>
          ))}
        </div>
      </div>
    );
  }),
  demo("react-loading-skeleton", () => <Skeleton count={3} width={220} enableAnimation={false} />),
  demo("react-spinners", () => <BarLoader />),
  demo("react-qr-code", () => <QRCode value="https://example.com" size={120} />),
  demo("lucide-react", () => (
    <p>
      <Camera /> <Search /> <Star fill="currentColor" />
    </p>
  )),
  demo("react-icons", () => (
    <p style={{ fontSize: 32 }}>
      <FaBeer /> <FaHeart />
    </p>
  )),
  demo("react-markdown", () => (
    <Markdown>{"## Release notes\n\n- **Faster** swaps\n- [Docs](#docs)\n\n> Quoted"}</Markdown>
  )),
  demo("react-wrap-balancer", () => (
    <h2 style={{ width: 220 }}>
      <Balancer>A headline that should wrap evenly across lines</Balancer>
    </h2>
  )),
  demo("react-fast-marquee", () => <Marquee play={false}>Breaking news · More at eleven</Marquee>),
];
