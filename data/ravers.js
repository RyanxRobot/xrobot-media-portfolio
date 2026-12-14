/* Colorado Ravers content (coloradoravers.xrobot.media): festival galleries and aftermovies.
   Hand edits are fine; keep it valid JSON after the = sign.
   events: newest first. "upcoming" shows a "share your footage" card instead of a gallery.
     id        the gallery address: coloradoravers.xrobot.media/galleries/<id>
     photos    in order. A photo that is also on your Photography page (same file) takes its title,
               caption and date from data/photography.js, so those are written in one place.
     photographyEvent  the Photography page event whose date, place and write-up fill in what is missing here.
     credit    who took the photos (a photo can have its own "credit").
     schedule  (the upcoming show) when each night starts and ends and when the footage windows change,
               with the Denver offset written in. The home page countdown and the upload page both use it.
   aftermovies: YouTube video ids, shown in this order. */
window.XR_DATA = window.XR_DATA || {};
window.XR_DATA["ravers"] = {
  "version": 1,
  "events": [
    {
      "id": "decadence-26-27",
      "name": "Decadence 26-27",
      "date": "Dec 30 – 31, 2026",
      "upcoming": true,
      "blurb": "Two nights to ring in 2027. Shooting the show? Share your photos and videos and help make the community aftermovie.",
      "schedule": {
        "timeZone": "America/Denver",
        "night1Start": "2026-12-30T18:00:00-07:00",
        "night1End": "2026-12-31T02:00:00-07:00",
        "night2Start": "2026-12-31T18:00:00-07:00",
        "night2End": "2027-01-01T02:00:00-07:00",
        "editingStarts": "2027-01-08T02:00:00-07:00",
        "lateWindowStarts": "2027-01-15T02:00:00-07:00",
        "aftermovieCloses": "2027-01-29T02:00:00-07:00"
      }
    },
    {
      "id": "decadence-25-26",
      "name": "Decadence 25-26",
      "date": "Dec 30 – 31, 2025",
      "photographyEvent": "Decadence 25-26",
      "credit": "Ryan Wilson",
      "blurb": "Frames from Decadence 25-26, from Gareth Emery through the first hours of 2026.",
      "cover": "assets/decadence/01.jpg",
      "photos": [
        {
          "src": "assets/photos/concerts/decadence-25-26/decadence-25-26-01.jpg"
        },
        {
          "src": "assets/photos/concerts/decadence-25-26/decadence-25-26-02.jpg"
        },
        {
          "src": "assets/decadence/01.jpg",
          "date": "Jan 1, 2026 · 12:36 AM"
        },
        {
          "src": "assets/decadence/02.jpg",
          "date": "Jan 1, 2026 · 12:39 AM"
        },
        {
          "src": "assets/decadence/03.jpg",
          "date": "Jan 1, 2026 · 12:39 AM"
        },
        {
          "src": "assets/decadence/04.jpg",
          "date": "Jan 1, 2026 · 12:39 AM"
        },
        {
          "src": "assets/decadence/05.jpg",
          "date": "Jan 1, 2026 · 12:57 AM"
        },
        {
          "src": "assets/photos/concerts/decadence-25-26/decadence-25-26-03.jpg"
        },
        {
          "src": "assets/decadence/07.jpg",
          "date": "Jan 1, 2026 · 12:57 AM"
        },
        {
          "src": "assets/decadence/08.jpg",
          "date": "Jan 1, 2026 · 1:23 AM"
        },
        {
          "src": "assets/decadence/09.jpg",
          "date": "Jan 1, 2026 · 1:29 AM"
        },
        {
          "src": "assets/decadence/10.jpg",
          "date": "Jan 1, 2026 · 1:29 AM"
        },
        {
          "src": "assets/decadence/11.jpg",
          "date": "Jan 1, 2026 · 1:30 AM"
        },
        {
          "src": "assets/decadence/12.jpg",
          "date": "Jan 1, 2026 · 1:30 AM"
        },
        {
          "src": "assets/decadence/13.jpg",
          "date": "Jan 1, 2026 · 1:47 AM"
        },
        {
          "src": "assets/decadence/14.jpg",
          "date": "Jan 1, 2026 · 1:47 AM"
        },
        {
          "src": "assets/decadence/15.jpg",
          "date": "Jan 1, 2026 · 1:57 AM"
        },
        {
          "src": "assets/decadence/16.jpg",
          "date": "Jan 1, 2026 · 1:58 AM"
        }
      ]
    },
    {
      "id": "decadence-24-25",
      "name": "Decadence 24-25",
      "photographyEvent": "Decadence 24-25",
      "credit": "Ryan Wilson",
      "cover": "assets/photos/concerts/decadence-24-25/decadence-24-25-04.jpg",
      "photos": [
        {
          "src": "assets/photos/concerts/decadence-24-25/decadence-24-25-01.jpg"
        },
        {
          "src": "assets/photos/concerts/decadence-24-25/decadence-24-25-02.jpg"
        },
        {
          "src": "assets/photos/concerts/decadence-24-25/decadence-24-25-03.jpg"
        },
        {
          "src": "assets/photos/concerts/decadence-24-25/decadence-24-25-04.jpg"
        },
        {
          "src": "assets/photos/concerts/decadence-24-25/decadence-24-25-05.jpg"
        }
      ]
    }
  ],
  "aftermovies": [
    {
      "title": "Overload Festival",
      "meta": "FESTIVAL AFTERMOVIE",
      "yt": "Aha9Fe_qQHg"
    },
    {
      "title": "SKYLAB 2016: A New Dimension",
      "meta": "2016 · COMMUNITY AFTERMOVIE",
      "yt": "9C-A0Z6pjuI"
    },
    {
      "title": "HallowFreakinWeen",
      "meta": "2015 · COMMUNITY AFTERMOVIE",
      "yt": "8GURJU39970"
    },
    {
      "title": "SKYLAB XX",
      "meta": "2014 · COMMUNITY AFTERMOVIE",
      "yt": "8XcSwe2ZPvA"
    }
  ]
};
