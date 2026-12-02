<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * WebDAV's XML (RFC 4918) as CalDAV (RFC 4791) uses it: what a PROPFIND or a REPORT asks for, and the multistatus
 * that answers it. Names are in Clark notation, "{DAV:}getetag". A property's value is null for an empty element,
 * text, or a list of elements, each [name, value, attributes].
 *
 * @phpstan-type Value string|list<array{0: string, 1?: mixed, 2?: array<string, string>}>|null
 */
final class Xml
{
    public const string DAV = 'DAV:';
    public const string CALDAV = 'urn:ietf:params:xml:ns:caldav';
    public const string CALENDARSERVER = 'http://calendarserver.org/ns/';
    public const string ICAL = 'http://apple.com/ns/ical/';

    private const array PREFIXES = [self::DAV => 'd', self::CALDAV => 'c', self::CALENDARSERVER => 'cs', self::ICAL => 'a'];

    private \DOMDocument $document;
    private \DOMElement $multistatus;
    private int $prefixes = 0;

    public function __construct()
    {
        $this->document = new \DOMDocument('1.0', 'UTF-8');
        $this->multistatus = $this->document->createElementNS(self::DAV, 'd:multistatus');
        foreach (self::PREFIXES as $namespace => $prefix) {
            $this->multistatus->setAttributeNS('http://www.w3.org/2000/xmlns/', "xmlns:{$prefix}", $namespace);
        }
        $this->document->appendChild($this->multistatus);
    }

    /** A request's XML body, or null when it has none or it isn't XML. */
    public static function parse(string $body): ?\DOMDocument
    {
        if (trim($body) === '') {
            return null;
        }
        $document = new \DOMDocument();
        $previous = libxml_use_internal_errors(true);
        $loaded = $document->loadXML($body, LIBXML_NONET);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);

        return $loaded ? $document : null;
    }

    public static function name(\DOMNode $node): string
    {
        return '{' . ($node->namespaceURI ?? '') . '}' . ($node->localName ?? '');
    }

    /**
     * The properties a PROPFIND or a REPORT asks for, by name; null for all of them (no body, <allprop/>, <propname/>).
     *
     * @return list<string>|null
     */
    public static function requested(?\DOMDocument $document): ?array
    {
        $root = $document?->documentElement;
        if ($root === null) {
            return null;
        }
        foreach ($root->childNodes as $child) {
            if ($child instanceof \DOMElement && self::name($child) === '{DAV:}prop') {
                $names = [];
                foreach ($child->childNodes as $property) {
                    if ($property instanceof \DOMElement) {
                        $names[] = self::name($property);
                    }
                }

                return $names;
            }
        }

        return null;
    }

    /**
     * The elements of a name anywhere in the document.
     *
     * @return list<\DOMElement>
     */
    public static function elements(\DOMDocument $document, string $namespace, string $name): array
    {
        $found = [];
        foreach ($document->getElementsByTagNameNS($namespace, $name) as $element) {
            $found[] = $element;
        }

        return $found;
    }

    /**
     * A response for a resource: the properties asked for that it has, with 200, and those it hasn't, with 404.
     *
     * @param array<string, Value> $properties by name
     * @param list<string>|null    $requested  null for all it has
     */
    public function add(string $href, array $properties, ?array $requested): void
    {
        $response = $this->element('{DAV:}response');
        $response->appendChild($this->element('{DAV:}href', self::href($href)));
        $found = [];
        $missing = [];
        foreach ($requested ?? array_keys($properties) as $name) {
            if (array_key_exists($name, $properties)) {
                $found[$name] = $properties[$name];
            } else {
                $missing[] = $name;
            }
        }
        if ($found !== [] || $missing === []) {
            $prop = $this->element('{DAV:}prop');
            foreach ($found as $name => $value) {
                $prop->appendChild($this->element($name, $value));
            }
            $response->appendChild($this->propstat($prop, '200 OK'));
        }
        if ($missing !== []) {
            $prop = $this->element('{DAV:}prop');
            foreach ($missing as $name) {
                $prop->appendChild($this->element($name));
            }
            $response->appendChild($this->propstat($prop, '404 Not Found'));
        }
        $this->multistatus->appendChild($response);
    }

    /**
     * A response that refuses to set properties (PROPPATCH), each with 403.
     *
     * @param list<string> $names
     */
    public function refuse(string $href, array $names): void
    {
        $response = $this->element('{DAV:}response');
        $response->appendChild($this->element('{DAV:}href', self::href($href)));
        $prop = $this->element('{DAV:}prop');
        foreach ($names as $name) {
            $prop->appendChild($this->element($name));
        }
        $response->appendChild($this->propstat($prop, '403 Forbidden'));
        $this->multistatus->appendChild($response);
    }

    /** A response for a resource that isn't there. */
    public function missing(string $href): void
    {
        $response = $this->element('{DAV:}response');
        $response->appendChild($this->element('{DAV:}href', self::href($href)));
        $response->appendChild($this->element('{DAV:}status', 'HTTP/1.1 404 Not Found'));
        $this->multistatus->appendChild($response);
    }

    public function xml(): string
    {
        // Elements made apart declare their namespaces again: read back, they're declared once, at the top.
        $clean = new \DOMDocument('1.0', 'UTF-8');
        $clean->loadXML((string) $this->document->saveXML(), LIBXML_NSCLEAN);

        return (string) $clean->saveXML();
    }

    private function propstat(\DOMElement $prop, string $status): \DOMElement
    {
        $propstat = $this->element('{DAV:}propstat');
        $propstat->appendChild($prop);
        $propstat->appendChild($this->element('{DAV:}status', "HTTP/1.1 {$status}"));

        return $propstat;
    }

    /**
     * @param Value                 $value
     * @param array<string, string> $attributes
     */
    private function element(string $name, mixed $value = null, array $attributes = []): \DOMElement
    {
        if (preg_match('/^\{([^}]*)\}(.+)$/', $name, $match) !== 1) {
            throw new \InvalidArgumentException("Not a name: {$name}");
        }
        [, $namespace, $local] = $match;
        $prefix = self::PREFIXES[$namespace] ?? null;
        if ($namespace === '') {
            $element = $this->document->createElement($local);
        } else {
            $element = $this->document->createElementNS($namespace, ($prefix ?? 'x' . $this->prefixes++) . ':' . $local);
        }
        foreach ($attributes as $attribute => $attributeValue) {
            $element->setAttribute($attribute, $attributeValue);
        }
        if (is_string($value)) {
            $element->appendChild($this->document->createTextNode($value));
        } elseif (is_array($value)) {
            foreach ($value as $child) {
                /** @var array{0: string, 1?: Value, 2?: array<string, string>} $child */
                $element->appendChild($this->element($child[0], $child[1] ?? null, $child[2] ?? []));
            }
        }

        return $element;
    }

    /** A path as an href: each segment percent-encoded as it needs to be. */
    private static function href(string $path): string
    {
        return implode('/', array_map(rawurlencode(...), explode('/', $path)));
    }
}
